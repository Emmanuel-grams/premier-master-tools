"""Serve the panel folder for demo mode in a browser, with caching off.
Usage: python tests/serve.py [port]   (from the project folder)"""
import http.server, os, sys, functools

class NoCache(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store, must-revalidate')
        self.send_header('Expires', '0')
        super().end_headers()
    def log_message(self, *a):
        pass

if __name__ == '__main__':
    port = int(os.environ.get('PORT') or (sys.argv[1] if len(sys.argv) > 1 else 8765))
    print('serving on', port, flush=True)
    root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'extension')
    handler = functools.partial(NoCache, directory=os.path.abspath(root))
    http.server.ThreadingHTTPServer(('127.0.0.1', port), handler).serve_forever()
