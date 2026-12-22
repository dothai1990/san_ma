"""Create the release keystore, keystore.properties, fingerprint.txt and assetlinks.json.
Run once: python make_keystore.py [--package vn.sanma.game]
Refuses to overwrite an existing keystore: losing it means the app can never be updated in place.
Add --assetlinks-only to rewrite fingerprint.txt/assetlinks.json (e.g. after a package rename)."""
import argparse
import json
import re
import secrets
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
KS_DIR = HERE / "keystore"
JKS = KS_DIR / "release.jks"
PROPS = KS_DIR / "keystore.properties"
JAVA_HOME = Path(r"D:\Users\thaidv\tools\android\jdk-17")
KEYTOOL = JAVA_HOME / "bin" / "keytool.exe"
ALIAS = "sanma"


def read_props():
    out = {}
    for line in PROPS.read_text(encoding="utf-8").splitlines():
        if "=" in line:
            k, v = line.split("=", 1)
            out[k.strip()] = v.strip()
    return out


def fingerprint(props):
    res = subprocess.run(
        [str(KEYTOOL), "-list", "-v", "-keystore", str(JKS), "-alias", props["keyAlias"],
         "-storepass", props["storePassword"]],
        capture_output=True, text=True, check=True)
    m = re.search(r"SHA256:\s*([0-9A-F:]{95})", res.stdout)
    if not m:
        raise SystemExit("SHA256 fingerprint not found in keytool output")
    return m.group(1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--package", default="vn.sanma.game")
    ap.add_argument("--assetlinks-only", action="store_true")
    a = ap.parse_args()

    if not a.assetlinks_only:
        if JKS.exists():
            raise SystemExit(f"{JKS} already exists - not overwriting")
        KS_DIR.mkdir(exist_ok=True)
        pw = secrets.token_urlsafe(18)
        subprocess.run(
            [str(KEYTOOL), "-genkeypair", "-v", "-keystore", str(JKS), "-alias", ALIAS,
             "-keyalg", "RSA", "-keysize", "2048", "-validity", "10000",
             "-storetype", "PKCS12", "-storepass", pw, "-keypass", pw,
             "-dname", "CN=San Ma, OU=Game, O=San Ma, C=VN"],
            check=True, capture_output=True)
        PROPS.write_text(
            f"storeFile=release.jks\nstorePassword={pw}\nkeyAlias={ALIAS}\nkeyPassword={pw}\n",
            encoding="utf-8")

    fp = fingerprint(read_props())
    (KS_DIR / "fingerprint.txt").write_text(
        f"package: {a.package}\nSHA-256: {fp}\n", encoding="utf-8")
    links = [{
        "relation": ["delegate_permission/common.handle_all_urls"],
        "target": {"namespace": "android_app", "package_name": a.package,
                   "sha256_cert_fingerprints": [fp]},
    }]
    (HERE / "assetlinks.json").write_text(json.dumps(links, indent=2) + "\n", encoding="utf-8")
    print("fingerprint:", fp)


if __name__ == "__main__":
    main()
