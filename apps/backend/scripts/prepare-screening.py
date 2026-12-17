"""Opt-in release workstation utility. Never imported or invoked by the API."""
import gzip
import hashlib
import io
import json
import os
import sys
import urllib.request
import zipfile

WHEEL = "4853482f395c3a151937f6991272540fcbf531464f254a347bf7c89f53c8cff7"
ASSET = "3c1baed62596de36860824eb3f436d5932d37ca8b06e59df78f5a44ec175afe4"


def prepare(destination):
    with urllib.request.urlopen("https://pypi.org/pypi/Django/5.2.12/json", timeout=30) as response:
        release = json.load(response)
    artifact, = [f for f in release["urls"] if f["digests"]["sha256"] == WHEEL and not f["yanked"]]
    if not artifact["url"].startswith("https://files.pythonhosted.org/"):
        raise ValueError()
    with urllib.request.urlopen(artifact["url"], timeout=45) as response:
        wheel = response.read(10_000_000)
    if hashlib.sha256(wheel).hexdigest() != WHEEL:
        raise ValueError()
    with zipfile.ZipFile(io.BytesIO(wheel)) as archive:
        compressed = archive.read("django/contrib/auth/common-passwords.txt.gz")
    if hashlib.sha256(compressed).hexdigest() != ASSET:
        raise ValueError()
    content = gzip.decompress(compressed)
    if not content.endswith(b"\n") or b"\r" in content:
        raise ValueError()
    records = content[:-1].split(b"\n")
    digests = sorted(hashlib.sha256(row).digest() for row in records)
    if not all(records) or len(records) != 19640 or len(set(digests)) != len(records):
        raise ValueError()
    eligible = sum(15 <= len(row.decode("utf-8")) <= 128 and len(row) <= 512 for row in records)
    with os.fdopen(os.open(destination, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), "wb") as output:
        output.writelines(digests)
    print(json.dumps({"rows": len(records), "eligible": eligible, "bytes": len(records) * 32}))


if __name__ == "__main__":
    try:
        prepare(sys.argv[1])
    except Exception:
        sys.exit("Screening input rejected; check pinned release and fresh output path")
