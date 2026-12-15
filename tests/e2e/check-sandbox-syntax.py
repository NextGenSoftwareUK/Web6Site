"""Check the canonical sandbox's executable inline scripts without running them."""

from html.parser import HTMLParser
from pathlib import Path
import subprocess
import sys


class InlineScripts(HTMLParser):
    def __init__(self):
        super().__init__()
        self.scripts = []
        self.current = None

    def handle_starttag(self, tag, attrs):
        if tag != "script":
            return
        attrs = dict(attrs)
        script_type = (attrs.get("type") or "").strip().lower()
        mode = {
            "": "commonjs",
            "text/javascript": "commonjs",
            "application/javascript": "commonjs",
            "module": "module",
        }.get(script_type)
        if "src" not in attrs and mode is not None:
            line, _ = self.getpos()
            self.current = (line, mode, [])

    def handle_data(self, data):
        if self.current is not None:
            self.current[2].append(data)

    def handle_endtag(self, tag):
        if tag == "script" and self.current is not None:
            self.scripts.append(self.current)
            self.current = None


def main():
    page = Path(sys.argv[1]) if len(sys.argv) > 1 else (
        Path(__file__).resolve().parents[2] / "web6-sandbox.html"
    )
    parser = InlineScripts()
    parser.feed(page.read_text(encoding="utf-8-sig"))
    parser.close()
    if parser.current is not None:
        sys.exit(f"{page}:{parser.current[0]}: unclosed inline script")
    if not parser.scripts:
        sys.exit(f"{page}: no inline JavaScript found")

    failed = False
    for line, mode, chunks in parser.scripts:
        source = "\n" * (line - 1) + "".join(chunks)
        result = subprocess.run(
            ["node", "--check", f"--input-type={mode}"],
            input=source.encode("utf-8"),
            capture_output=True,
        )
        if result.returncode != 0:
            failed = True
            print(f"{page}:{line}: invalid inline {mode} script", file=sys.stderr)
            print(result.stderr.decode("utf-8", errors="replace"), file=sys.stderr)
    if failed:
        return 1
    print(f"Parsed {len(parser.scripts)} inline scripts in {page}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
