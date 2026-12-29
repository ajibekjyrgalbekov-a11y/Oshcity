"""Есть ли что публиковать: сравнивает данные с последним сохранением без отметок времени. Код 0 — есть, 1 — нет.
Раз в час публикуем в любом случае, чтобы дата обновления на сайте была свежей."""
import json, subprocess, sys, time


def clean(x):
    if isinstance(x, dict):
        return {k: clean(v) for k, v in x.items() if k not in ("updated", "new")}
    return [clean(v) for v in x] if isinstance(x, list) else x


def git(*a):
    return subprocess.run(["git", *a], capture_output=True, text=True, encoding="utf-8")


def differs(path):
    old = git("show", "HEAD:" + path)
    try:
        now = open(path, encoding="utf-8").read()
        return old.returncode != 0 or (clean(json.loads(old.stdout)) != clean(json.loads(now)) if path.endswith(".json") else old.stdout != now)
    except (OSError, ValueError):
        return True


if __name__ == "__main__":
    git("add", "-A", "-N", "site/data", "site/kv", "export/seen.json", "export/notified.json")
    files = [f for f in git("diff", "--name-only", "HEAD", "--", "site/data", "site/kv", "export").stdout.split("\n") if f]
    last = git("log", "-1", "--format=%ct", "--", "site/data/index.json").stdout.strip() or "0"
    stale = time.time() - int(last) > 3300
    hit = [f for f in files if differs(f)]
    print("Изменилось:", hit[:10], "| прошёл час:", stale)
    sys.exit(0 if hit or stale else 1)
