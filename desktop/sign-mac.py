"""Sign the packaged server's Mach-O files before signing the app itself."""
import subprocess
import sys
from pathlib import Path


def sign(app, identity):
    server = app / 'Contents/Resources/server'
    magic = {b'\xcf\xfa\xed\xfe', b'\xfe\xed\xfa\xcf', b'\xca\xfe\xba\xbe', b'\xbe\xba\xfe\xca'}

    def codesign(path):
        subprocess.run(['codesign', '--force', '--sign', identity, '--options', 'runtime', '--timestamp', str(path)], check=True)

    for path in server.rglob('*'):
        if path.is_file() and not path.is_symlink():
            with path.open('rb') as file:
                if file.read(4) in magic:
                    codesign(path)
    framework = server / '_internal/Python.framework'
    if framework.exists():
        codesign(framework)
    codesign(app)


if __name__ == '__main__':
    sign(Path(sys.argv[1]), sys.argv[2])
