"""Check the QAI CLI against a disposable copy of Pallets' Flaskr tutorial database."""

import argparse
import json
import os
import secrets
import socket
import sqlite3
import subprocess
import sys
import tempfile
import threading
from contextlib import closing, contextmanager
from pathlib import Path
from time import monotonic

from flask import redirect, request, session
from werkzeug.serving import make_server

CLI = Path(__file__).resolve().parents[1] / "src" / "index.js"
FAULTS = {
    "healthy": "",
    "missing": """
        CREATE TRIGGER drop_insert BEFORE INSERT ON post
        BEGIN SELECT RAISE(IGNORE); END;
    """,
    "duplicate": """
        CREATE TRIGGER repeat_insert AFTER INSERT ON post
        WHEN NEW.id = 2 BEGIN
            INSERT INTO post (title, body, author_id)
            VALUES (NEW.title, NEW.body, NEW.author_id);
        END;
    """,
}


def rows(db):
    with closing(sqlite3.connect(f"{db.as_uri()}?mode=ro", uri=True)) as connection:
        connection.row_factory = sqlite3.Row
        return [dict(row) for row in connection.execute("SELECT * FROM post ORDER BY id")]


@contextmanager
def serve(tutorial, fault, target):
    if str(tutorial) not in sys.path:
        sys.path.insert(0, str(tutorial))
    from flaskr import create_app
    from flaskr.db import get_db, init_db

    with tempfile.TemporaryDirectory(prefix="qai-flaskr-") as directory:
        db = Path(directory) / "blog.sqlite"
        app = create_app({"DATABASE": str(db), "TESTING": True, "SECRET_KEY": secrets.token_bytes()})
        with app.app_context():
            init_db()
            get_db().executescript((tutorial / "tests" / "data.sql").read_text())
            get_db().executescript(FAULTS[fault])

        posts = []

        @app.before_request
        def count_writes():
            if request.method == "POST":
                posts.append(request.path)

        @app.get("/start")
        def start():
            session["user_id"] = 1
            return redirect(target)

        @app.get("/api/posts")
        def collection():
            return rows(db)

        with socket.create_server(("127.0.0.1", 0)) as listener:
            server = make_server("127.0.0.1", 0, app, fd=listener.fileno())
        with server:
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                yield f"http://127.0.0.1:{server.port}/start", db, posts
            finally:
                server.shutdown()
                thread.join()


def run(cli, url, title, body):
    started = monotonic()
    result = subprocess.run(
        ["node", str(cli), "flow", url, "--submit", "Save", "--data", f"title={title}",
         "--data", f"body={body}", "--verify-create", "/api/posts", "--json"],
        env={k: v for k, v in os.environ.items() if not k.endswith("_API_KEY")},
        capture_output=True, text=True, timeout=60,
    )
    if not result.stdout:
        raise RuntimeError(result.stderr or f"QAI exited {result.returncode} without a report")
    report = json.loads(result.stdout)
    return {"exit": result.returncode, "status": report["status"], **report["verification"],
            "elapsed_ms": round((monotonic() - started) * 1000)}


def check(tutorial, cli, fault):
    title, body = "Flaskr persistence check", "Keep spaces & punctuation = intact."
    with serve(tutorial, fault, "/create") as (url, db, posts):
        before = rows(db)
        result = run(cli, url, title, body)
        after = rows(db)
        new = after[len(before):]
        observed = {"case": fault, "posts": len(posts), "new_rows": len(new), **result}
        print(json.dumps(observed), flush=True)
        expected = {
            "healthy": (0, "verified", "created", 1),
            "missing": (1, "failed", "missing", 0),
            "duplicate": (1, "failed", "duplicate", 2),
        }[fault]
        if (result["exit"], result["status"], result["outcome"], len(new)) != expected:
            raise SystemExit(f"Unexpected result for {fault}")
        if posts != ["/create"] or after[:len(before)] != before or any(
            (row["title"], row["body"], row["author_id"]) != (title, body, 1) for row in new
        ):
            raise SystemExit("Unexpected POST or database change")
        if fault == "healthy":
            retry = run(cli, url, title, body)
            print(json.dumps({"case": "repeat", "posts": len(posts) - 1, **retry}), flush=True)
            if ((retry["exit"], retry["outcome"]) != (2, "existing")
                    or len(posts) != 1 or rows(db) != after):
                raise SystemExit("The repeat must stop before another write")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tutorial", type=Path, help="Path to Flask 3.1.2 examples/tutorial")
    parser.add_argument("--cli", type=Path, default=CLI, help="Path to QAI's src/index.js")
    args = parser.parse_args()
    for case in FAULTS:
        check(args.tutorial.resolve(), args.cli.resolve(), case)
