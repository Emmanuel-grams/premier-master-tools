#!/usr/bin/env python3
"""Premier Master Tools - local speech-to-text helper.

Transcribes a WAV file with word timestamps and writes JSON:
    {"language": "en", "engine": "faster-whisper", "words": [{"w": "Hello", "s": 0.12, "e": 0.48, "p": 0.98}, ...]}

Uses faster-whisper when installed (fast, runs on CPU or an NVIDIA GPU), otherwise
openai-whisper. Progress is printed as "PROGRESS 0.42" lines for the panel.

Install one of them once:
    pip install faster-whisper
    pip install openai-whisper
"""
import argparse
import json
import sys

FILLER_PROMPT = "Umm, let me think like, hmm... Okay, here's what I'm, like, thinking. Uh, so, you know, I mean."


def emit(kind, value):
    print(f"{kind} {value}", flush=True)


def run_faster(args):
    from faster_whisper import WhisperModel

    device = args.device
    compute = "auto"
    if device == "auto":
        try:
            import ctranslate2
            device = "cuda" if ctranslate2.get_cuda_device_count() > 0 else "cpu"
        except Exception:
            device = "cpu"
    if device == "cpu":
        compute = "int8"
    emit("STAGE", f"Loading the {args.model} model on {device}")
    model = WhisperModel(args.model, device=device, compute_type=compute)
    segments, info = model.transcribe(
        args.audio,
        language=None if args.language in ("", "auto") else args.language,
        word_timestamps=True,
        vad_filter=False,
        initial_prompt=FILLER_PROMPT if args.fillers else None,
        condition_on_previous_text=False,
        beam_size=5,
    )
    duration = max(1e-6, float(getattr(info, "duration", 0) or 0))
    words = []
    for seg in segments:
        for w in seg.words or []:
            words.append({"w": w.word.strip(), "s": round(w.start, 3), "e": round(w.end, 3), "p": round(w.probability, 3)})
        emit("PROGRESS", f"{min(1.0, seg.end / duration):.3f}")
    return {"language": info.language, "engine": "faster-whisper", "words": words}


def run_openai(args):
    import whisper

    emit("STAGE", f"Loading the {args.model} model")
    device = None if args.device == "auto" else args.device
    model = whisper.load_model(args.model, device=device)
    result = model.transcribe(
        args.audio,
        language=None if args.language in ("", "auto") else args.language,
        word_timestamps=True,
        initial_prompt=FILLER_PROMPT if args.fillers else None,
        condition_on_previous_text=False,
        verbose=None,
    )
    words = []
    for seg in result.get("segments", []):
        for w in seg.get("words", []) or []:
            words.append({"w": str(w["word"]).strip(), "s": round(w["start"], 3), "e": round(w["end"], 3), "p": round(w.get("probability", 0), 3)})
    emit("PROGRESS", "1.0")
    return {"language": result.get("language"), "engine": "openai-whisper", "words": words}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--audio", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--model", default="small")
    ap.add_argument("--language", default="auto")
    ap.add_argument("--device", default="auto")
    ap.add_argument("--fillers", action="store_true")
    ap.add_argument("--check", action="store_true", help="only report which engine is available")
    args = ap.parse_args()

    engines = []
    try:
        import faster_whisper  # noqa: F401
        engines.append("faster-whisper")
    except Exception:
        pass
    try:
        import whisper  # noqa: F401
        engines.append("openai-whisper")
    except Exception:
        pass

    if args.check:
        print(json.dumps({"engines": engines, "python": sys.version.split()[0]}))
        return 0 if engines else 3

    if not engines:
        print("NO_ENGINE Install faster-whisper:  pip install faster-whisper", file=sys.stderr)
        return 3

    try:
        data = run_faster(args) if engines[0] == "faster-whisper" else run_openai(args)
    except Exception as e:  # report the reason to the panel
        print(f"ERROR {type(e).__name__}: {e}", file=sys.stderr)
        return 2
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False)
    emit("DONE", args.out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
