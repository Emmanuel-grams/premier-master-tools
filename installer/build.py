"""Build the Windows installer and the zip for macOS and manual installs. No outside tools needed:
it uses the C# compiler that comes with Windows (.NET Framework 4).

    python installer/build.py              dist/PremierMasterTools-Setup-<version>.exe and dist/PremierMasterTools-<version>.zip
    python installer/build.py --snapshot   also installer/build/Setup-snapshot.exe, which can draw every page to PNG files

The version comes from extension/CSXS/manifest.xml (ExtensionBundleVersion).
"""
import os, re, sys, subprocess, zipfile, time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
EXT = os.path.join(ROOT, 'extension')
BUILD = os.path.join(HERE, 'build')
DIST = os.path.join(ROOT, 'dist')
SKIP_DIRS = {'.claude', '.git', '__pycache__', 'node_modules'}
SKIP_FILES = {'.DS_Store', 'Thumbs.db', 'desktop.ini'}


def version():
    with open(os.path.join(EXT, 'CSXS', 'manifest.xml'), encoding='utf-8') as f:
        m = re.search(r'ExtensionBundleVersion="([^"]+)"', f.read())
    if not m:
        sys.exit('No ExtensionBundleVersion in extension/CSXS/manifest.xml')
    return m.group(1)


def files(top):
    for d, dirs, names in os.walk(top):
        dirs[:] = sorted(x for x in dirs if x not in SKIP_DIRS)
        for n in sorted(names):
            if n in SKIP_FILES or n.endswith('.pyc'):
                continue
            yield os.path.join(d, n)


def add(z, path, arc):
    info = zipfile.ZipInfo(arc.replace('\\', '/'), time.localtime(os.path.getmtime(path))[:6])
    info.compress_type = zipfile.ZIP_DEFLATED
    info.external_attr = 0o644 << 16
    with open(path, 'rb') as f:
        z.writestr(info, f.read(), compresslevel=9)


def payload(path):
    """The panel itself, as the installer unpacks it into ...\\CEP\\extensions\\com.eg.premiermastertools."""
    n = 0
    with zipfile.ZipFile(path, 'w') as z:
        for f in files(EXT):
            add(z, f, os.path.relpath(f, EXT))
            n += 1
    return n


def csc():
    win = os.environ.get('WINDIR', r'C:\Windows')
    for fw in ('Framework64', 'Framework'):
        p = os.path.join(win, 'Microsoft.NET', fw, 'v4.0.30319', 'csc.exe')
        if os.path.exists(p):
            return p
    sys.exit('The C# compiler of .NET Framework 4 was not found (it is part of Windows 10 and 11).')


def build_info(v, path):
    num = '.'.join((re.findall(r'\d+', v) + ['0'] * 4)[:4])
    with open(path, 'w', encoding='utf-8', newline='\n') as f:
        f.write(f'''// Written by installer/build.py
using System.Reflection;
[assembly: AssemblyTitle("Premier Master Tools Setup")]
[assembly: AssemblyDescription("Installs the Premier Master Tools panel for Adobe Premiere Pro")]
[assembly: AssemblyCompany("EG")]
[assembly: AssemblyProduct("Premier Master Tools")]
[assembly: AssemblyCopyright("EG")]
[assembly: AssemblyVersion("{num}")]
[assembly: AssemblyFileVersion("{num}")]
[assembly: AssemblyInformationalVersion("{v}")]
namespace PMTSetup {{ static class BuildInfo {{ public const string Version = "{v}"; }} }}
''')


def compile_exe(out, defines=()):
    src = os.path.join(HERE, 'src')
    fonts = os.path.join(HERE, 'fonts')
    args = [csc(), '/nologo', '/target:winexe', '/optimize+', '/platform:anycpu', '/warn:4',
            '/out:' + out,
            '/win32icon:' + os.path.join(ROOT, 'branding', 'icon.ico'),
            '/win32manifest:' + os.path.join(HERE, 'app.manifest'),
            '/r:System.dll', '/r:System.Drawing.dll', '/r:System.Windows.Forms.dll',
            '/r:System.IO.Compression.dll', '/r:System.IO.Compression.FileSystem.dll',
            '/resource:' + os.path.join(BUILD, 'payload.zip') + ',payload.zip',
            '/resource:' + os.path.join(fonts, 'EGTessel-Regular.ttf') + ',EGTessel-Regular.ttf',
            '/resource:' + os.path.join(fonts, 'EGTessel-SemiBold.ttf') + ',EGTessel-SemiBold.ttf']
    if defines:
        args.append('/define:' + ';'.join(defines))
    args += [os.path.join(src, f) for f in sorted(os.listdir(src)) if f.endswith('.cs')]
    args.append(os.path.join(BUILD, 'BuildInfo.cs'))
    r = subprocess.run(args, capture_output=True, text=True)
    out_text = (r.stdout + r.stderr).strip()
    if out_text:
        print(out_text)
    if r.returncode != 0:
        sys.exit('The installer did not compile.')


def manual_zip(v, path):
    """For macOS and for installing by hand: the panel, the install scripts and the readme."""
    top = 'Premier Master Tools ' + v
    with zipfile.ZipFile(path, 'w') as z:
        for f in files(EXT):
            add(z, f, os.path.join(top, 'extension', os.path.relpath(f, EXT)))
        for f in files(os.path.join(ROOT, 'install')):
            add(z, f, os.path.join(top, 'install', os.path.relpath(f, os.path.join(ROOT, 'install'))))
        add(z, os.path.join(ROOT, 'README.md'), os.path.join(top, 'README.md'))


def main():
    v = version()
    os.makedirs(BUILD, exist_ok=True)
    os.makedirs(DIST, exist_ok=True)
    if not os.path.exists(os.path.join(ROOT, 'branding', 'icon.ico')):
        subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'make_icons.py')], check=True)
    n = payload(os.path.join(BUILD, 'payload.zip'))
    build_info(v, os.path.join(BUILD, 'BuildInfo.cs'))
    exe = os.path.join(DIST, f'PremierMasterTools-Setup-{v}.exe')
    compile_exe(exe)
    if '--snapshot' in sys.argv:
        compile_exe(os.path.join(BUILD, 'Setup-snapshot.exe'), ['SNAPSHOT'])
    zp = os.path.join(DIST, f'PremierMasterTools-{v}.zip')
    manual_zip(v, zp)
    kb = lambda p: f'{os.path.getsize(p) / 1024:,.0f} KB'
    print(f'Panel files: {n}')
    print(f'{os.path.relpath(exe, ROOT)}  {kb(exe)}')
    print(f'{os.path.relpath(zp, ROOT)}  {kb(zp)}')


if __name__ == '__main__':
    main()
