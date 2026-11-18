"""End-to-end security test for the Volcore sandbox. Windows + WSL2 only.

    python -I sandbox/tests/e2e.py            # uses sandbox/dist/volcore-sandbox.tar
    python -I sandbox/tests/e2e.py --keep     # leave the test distro installed

Imports the built image as a throwaway distro ("VolcoreE2E"), runs real jobs
through volcore-run exactly the way the desktop app does, asserts what a job
can and cannot do, then unregisters the distro. Nothing else on the machine
is touched.
"""
import base64
import io
import json
import os
import subprocess
import sys
import tarfile
import tempfile
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TAR = ROOT / "dist" / "volcore-sandbox.tar"
DISTRO = "VolcoreE2E"
PY = "docker.io/library/python@sha256:aa943ce411423c7582288f18707ff66eddcbaeb510502d747a72aeb34f30d159"
ENV = {**os.environ, "WSL_UTF8": "1"}
WSL = str(Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32" / "wsl.exe")

failures = []


def check(name, ok, detail=""):
    print(f"  {'PASS' if ok else 'FAIL'}  {name}" + (f"  ({detail})" if detail and not ok else ""))
    if not ok:
        failures.append(name)


def wsl(*args, stdin=None):
    return subprocess.run([WSL, *args], input=stdin, capture_output=True, env=ENV)


def collect(job_id):
    """What the desktop app runs after a job ends: the job's /out files as a base64 tar."""
    p = wsl("-d", DISTRO, "-u", "root", "--exec", "/usr/local/sbin/volcore-run", "collect", job_id)
    return p.returncode, p.stdout.decode(errors="replace"), p.stderr.decode(errors="replace")


def bundle(command, env=None, inputs=None):
    """Same layout as build_bundle() in sandbox-core/src/wsl.rs."""
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w", format=tarfile.GNU_FORMAT) as t:
        def add(name, data):
            info = tarfile.TarInfo(name)
            info.size = len(data)
            info.mode = 0o644
            t.addfile(info, io.BytesIO(data))
        add("meta/argv.b64", "".join(base64.b64encode(a.encode()).decode() + "\n" for a in command).encode())
        add("meta/env", "".join(f"{k}={v}\n" for k, v in (env or {}).items()).encode())
        for name, data in (inputs or {}).items():
            add(f"work/{name}", data.encode())
    return buf.getvalue()


def job(command, network="none", gpu=0, memory=512, timeout=120, pids=128, inputs=None, env=None, image=PY, job_id=None):
    args = ["-d", DISTRO, "-u", "root", "--exec", "/usr/local/sbin/volcore-run", "run",
            "--id", job_id or str(uuid.uuid4()), "--image", image, "--cpus-milli", "1000",
            "--memory-mb", str(memory), "--pids", str(pids), "--scratch-mb", "256",
            "--timeout", str(timeout), "--network", network, "--gpu", str(gpu)]
    p = wsl(*args, stdin=bundle(command, env, inputs))
    return p.returncode, p.stdout.decode(errors="replace"), p.stderr.decode(errors="replace")


PROBE = r'''
import json, os, socket, subprocess
r = {}
def t(name, fn):
    try: r[name] = fn()
    except Exception as e: r[name] = "BLOCKED:" + type(e).__name__
t("uid", os.getuid)
t("caps", lambda: [l.split()[1] for l in open("/proc/self/status") if l.startswith("CapEff")][0])
t("nnp", lambda: [l.split()[1] for l in open("/proc/self/status") if l.startswith("NoNewPrivs")][0])
t("seccomp", lambda: [l.split()[1] for l in open("/proc/self/status") if l.startswith("Seccomp:")][0])
t("host_uid", lambda: open("/proc/self/uid_map").read().split()[1])
t("write_root", lambda: open("/evil", "w").write("x"))
t("write_work", lambda: open("/work/o", "w").write("ok"))
t("mnt", lambda: os.listdir("/mnt"))
t("wsl_lib", lambda: os.listdir("/usr/lib/wsl"))
t("ifaces", lambda: sorted(os.listdir("/sys/class/net")))
t("mount", lambda: subprocess.run(["mount", "-t", "tmpfs", "x", "/tmp"], capture_output=True).returncode)
t("unshare", lambda: subprocess.run(["unshare", "-Ur", "true"], capture_output=True).returncode)
t("dmesg", lambda: subprocess.run(["dmesg"], capture_output=True).returncode)
t("raw_socket", lambda: socket.socket(socket.AF_INET, socket.SOCK_RAW, socket.IPPROTO_ICMP) and "OPEN")
t("inputs", lambda: sorted(os.listdir("/work")))
t("secret", lambda: os.environ.get("SECRET"))
print(json.dumps(r))
'''

NETPROBE = r'''
import json, socket, sys, urllib.request
r = {}
def tcp(target):
    host, port = target.rsplit(":", 1)
    s = socket.socket(); s.settimeout(3)
    try: s.connect((host, int(port))); return "OPEN"
    except Exception: return "blocked"
    finally: s.close()
try: r["https"] = urllib.request.urlopen("https://example.com", timeout=15).status
except Exception as e: r["https"] = "FAILED:" + str(e)
for target in sys.argv[1:]: r[target] = tcp(target)
print(json.dumps(r))
'''


def host_addresses():
    """The PC's LAN address + gateway and the WSL host adapter, to prove jobs can't reach them."""
    out = subprocess.run(["ipconfig"], capture_output=True, text=True, errors="replace").stdout
    addrs = []
    for line in out.splitlines():
        if ("IPv4" in line or "Default Gateway" in line) and ":" in line:
            value = line.split(":")[-1].strip()
            if value.count(".") == 3:
                addrs.append(value)
    return addrs


def main():
    if not TAR.exists():
        sys.exit(f"{TAR} not found; run sandbox/build.ps1 first")
    wsl("--unregister", DISTRO)
    tmp = tempfile.mkdtemp(prefix="volcore-e2e-")
    print(f"Importing {TAR.name} as {DISTRO}")
    p = wsl("--import", DISTRO, tmp, str(TAR), "--version", "2")
    if p.returncode != 0:
        sys.exit(f"import failed: {p.stdout.decode('utf-16le', errors='replace')}")
    try:
        run_checks()
    finally:
        if "--keep" not in sys.argv:
            wsl("--unregister", DISTRO)

    print(f"\n{len(failures)} failure(s)" if failures else "\nAll checks passed")
    sys.exit(1 if failures else 0)


def run_checks():
    print("\nVM configuration")
    status = wsl("-d", DISTRO, "-u", "root", "--exec", "/usr/local/sbin/volcore-run", "status").stdout.decode()
    check("sandbox reports ready", "ready=1" in status, status[:200])
    check("egress firewall loaded", "firewall=1" in status)
    check("no tamper events", "tamper=0" in status)
    for line in (ROOT / "tracked-files.txt").read_text().splitlines():
        line = line.strip()
        if line and not line.startswith("#"):
            import hashlib
            want = hashlib.sha256((ROOT / "rootfs" / line).read_bytes()).hexdigest()
            check(f"hash matches /{line}", f"hash={want} /{line}" in status)
    mnt = wsl("-d", DISTRO, "-u", "root", "--exec", "ls", "/mnt").stdout.decode().split()
    check("no Windows drives mounted in VM", "c" not in mnt, str(mnt))
    exe = wsl("-d", DISTRO, "-u", "root", "--exec", "sh", "-c",
              'f=$(find /usr/lib/wsl -iname "*.exe" | head -1); [ -n "$f" ] && cp "$f" /tmp/t.exe && chmod +x /tmp/t.exe && timeout 20 /tmp/t.exe /?')
    check("Windows programs cannot be launched (interop off)", exe.returncode != 0)

    print("\nJob isolation (no network)")
    rc, out, err = job(["python", "/work/probe.py"], inputs={"probe.py": PROBE, "data.csv": "a,b\n"},
                       env={"SECRET": 'spaces "quotes" $HOME'})
    check("probe job ran", rc == 0, err[-300:])
    r = json.loads(out.strip().splitlines()[-1]) if rc == 0 else {}
    check("container root is unprivileged on the VM", r.get("host_uid") not in (None, "0"), r.get("host_uid"))
    check("no capabilities", r.get("caps") == "0000000000000000", r.get("caps"))
    check("no_new_privs set", r.get("nnp") == "1")
    check("seccomp filter active", r.get("seccomp") == "2")
    check("root filesystem read-only", str(r.get("write_root", "")).startswith("BLOCKED"))
    check("/work writable", r.get("write_work") == 2)
    check("no /mnt contents", r.get("mnt") == [], r.get("mnt"))
    check("no WSL driver/library paths", str(r.get("wsl_lib", "")).startswith("BLOCKED"))
    check("only loopback network", r.get("ifaces") == ["lo"], r.get("ifaces"))
    check("mount denied", r.get("mount") not in (0, None))
    check("new user namespaces denied", r.get("unshare") not in (0, None))
    check("kernel log unreadable", r.get("dmesg") not in (0, None))
    check("raw sockets denied", str(r.get("raw_socket", "")).startswith("BLOCKED"))
    check("inputs delivered", r.get("inputs") == ["data.csv", "o", "probe.py"], r.get("inputs"))
    check("env passed verbatim", r.get("secret") == 'spaces "quotes" $HOME', r.get("secret"))

    print("\nEgress firewall")
    blocked = [f"{a}:445" for a in host_addresses()] + [f"{a}:80" for a in host_addresses()]
    blocked += ["169.254.169.254:80", "10.255.255.254:53", "10.213.0.1:22", "192.168.0.1:80",
                "aspmx.l.google.com:25", "smtp.gmail.com:587"]
    rc, out, err = job(["python", "/work/net.py", "1.1.1.1:443", *blocked], network="egress",
                       inputs={"net.py": NETPROBE})
    r = json.loads(out.strip().splitlines()[-1]) if rc == 0 else {}
    check("public internet reachable (https)", r.get("https") == 200, str(r.get("https")) + err[-200:])
    check("public TCP reachable", r.get("1.1.1.1:443") == "OPEN")
    for target in blocked:
        check(f"blocked {target}", r.get(target) == "blocked", r.get(target))

    print("\nResource limits")
    rc, _, _ = job(["python", "-c", "x = bytearray(800 * 1024 * 1024)"], memory=256)
    check("memory limit kills the job", rc == 137, rc)
    rc, out, _ = job(["python", "-c", "import time; print('start', flush=True); time.sleep(60)"], timeout=5)
    check("time limit stops the job", rc == 124 and "start" in out, rc)
    rc, out, _ = job(["python", "-c", "import os\nn=0\ntry:\n  while True:\n    if os.fork()==0:\n      import time; time.sleep(30); os._exit(0)\n    n+=1\nexcept OSError: print(n)"], pids=64, timeout=30)
    check("process limit stops fork bombs", rc == 0 and out.strip().isdigit() and int(out.strip()) < 64, out[-50:])

    print("\nJob outputs")
    out_id = str(uuid.uuid4())
    rc, _, err = job(["python", "-c",
                      "import os\n"
                      "open('/out/result.txt', 'w').write('hello')\n"
                      "os.symlink('/etc/passwd', '/out/link')\n"
                      "os.mkdir('/out/sub')\n"
                      "open('/out/sub/nested.txt', 'w').write('x')\n"], job_id=out_id)
    check("job writes files to /out", rc == 0, err[-200:])
    rc, b64, err = collect(out_id)
    check("collect returns the outputs", rc == 0 and b64.strip() != "", err[-200:])
    if rc == 0 and b64.strip():
        tar = tarfile.open(fileobj=io.BytesIO(base64.b64decode(b64)))
        members = {m.name.removeprefix("./"): m for m in tar.getmembers()}
        check("plain file comes back with its content",
              "result.txt" in members and tar.extractfile(members["result.txt"]).read() == b"hello")
        check("symlink is stored as a link, not followed",
              "link" in members and members["link"].issym() and members["link"].linkname == "/etc/passwd")
        check("no file contents copied in through the symlink",
              not any(m.isfile() and m.name.removeprefix("./") == "link" for m in tar.getmembers()))
    rc, again, _ = collect(out_id)
    check("outputs are handed over once", rc == 0 and again.strip() == "", again[:50])

    big_id = str(uuid.uuid4())
    job(["python", "-c", "open('/out/big.bin', 'wb').write(bytes(3 * 1024 * 1024))"], job_id=big_id)
    rc, _, err = collect(big_id)
    check("outputs over 2 MiB are refused", rc == 75 and "2 MiB" in err, (rc, err[-200:]))

    many_id = str(uuid.uuid4())
    job(["python", "-c", "[open('/out/f%d.txt' % i, 'w').write('x') for i in range(51)]"], job_id=many_id)
    rc, _, err = collect(many_id)
    check("more than 50 files is refused", rc == 75 and "50 files" in err, (rc, err[-200:]))

    none_id = str(uuid.uuid4())
    job(["true"], job_id=none_id)
    rc, b64, _ = collect(none_id)
    check("a job that writes nothing returns nothing", rc == 0 and b64.strip() == "", b64[:50])

    rc, _, _ = collect("../../etc")
    check("collect refuses a path-like job id", rc == 64, rc)

    print("\nInput validation")
    rc, _, err = job(["true"], image="docker.io/library/python:3.12")
    check("tag-only image refused", rc == 64, err[-100:])
    rc, _, err = job(["true"], image="quay.io/x/y@sha256:" + "a" * 64)
    check("non-allow-listed registry refused", rc == 64, err[-100:])
    p = wsl("-d", DISTRO, "-u", "root", "--exec", "/usr/local/sbin/volcore-run", "run", "--id", "../../etc",
            "--image", PY, "--cpus-milli", "1000", "--memory-mb", "512", "--pids", "64", "--scratch-mb", "64",
            "--timeout", "5", "--network", "none", "--gpu", "0", stdin=bundle(["true"]))
    check("path-like job id refused", p.returncode == 64)

    print("\nGPU")
    if "gpu=1" in status:
        rc, out, err = job(["nvidia-smi", "-L"], gpu=1)
        check("GPU job sees the GPU", rc == 0 and "GPU" in out, err[-300:])
        cuda = ("import ctypes; c = ctypes.CDLL('libcuda.so.1'); n = ctypes.c_int(); "
                "print(c.cuInit(0), c.cuDeviceGetCount(ctypes.byref(n)), n.value)")
        rc, out, err = job(["python", "-c", cuda], gpu=1)
        check("CUDA initializes in a hardened GPU job", rc == 0 and out.split()[:2] == ["0", "0"] and int(out.split()[2]) >= 1, out + err[-300:])
        rc, out, err = job(["python", "-c", "import os; print(os.path.exists('/usr/lib/wsl/lib'))"])
        check("non-GPU jobs get no GPU libraries", out.strip() == "False", out)
    else:
        print("  SKIP  no GPU exposed to WSL on this machine")

    print("\nTamper guard")
    tamper_id = str(uuid.uuid4())
    rc_job = subprocess.Popen([WSL, "-d", DISTRO, "-u", "root", "--exec", "/usr/local/sbin/volcore-run", "run",
                               "--id", tamper_id, "--image", PY, "--cpus-milli", "1000", "--memory-mb", "256",
                               "--pids", "64", "--scratch-mb", "64", "--timeout", "120", "--network", "none", "--gpu", "0"],
                              stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=ENV)
    rc_job.stdin.write(bundle(["python", "-c", "import time; time.sleep(100)"]))
    rc_job.stdin.close()
    import time
    time.sleep(8)
    # A person opening an interactive shell in the VM.
    subprocess.run([WSL, "-d", DISTRO, "-u", "root", "--", "bash", "-ic", "true"], capture_output=True, env=ENV)
    try:
        rc = rc_job.wait(timeout=30)
    except subprocess.TimeoutExpired:
        rc_job.kill()
        rc = None
    check("interactive shell kills the running job", rc not in (None, 0), rc)
    status = wsl("-d", DISTRO, "-u", "root", "--exec", "/usr/local/sbin/volcore-run", "status").stdout.decode()
    check("tamper event recorded", "tamper=1" in status, [l for l in status.splitlines() if "tamper" in l])
    rc, _, err = collect(tamper_id)
    check("outputs of a job that was tampered with are refused", rc == 75, (rc, err[-200:]))


if __name__ == "__main__":
    main()
