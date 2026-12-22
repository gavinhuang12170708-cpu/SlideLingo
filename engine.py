"""Layout reconstruction and local translation. All geometry is normalized."""

import hashlib
import json
from pathlib import Path
import re
import sqlite3
import subprocess
import threading

DATA = Path(__file__).resolve().parent / ".local"
LOCK = threading.Lock()
VERSION = "layout-3"


def join_box(a, b):
    a["w"] = max(a["x"] + a["w"], b["x"] + b["w"]) - a["x"]
    a["h"] = max(a["y"] + a["h"], b["y"] + b["h"]) - a["y"]
    a["text"] += " " + b["text"]


def layout(observations):
    """Join nearby word fragments, then wrapped text within one column."""
    lines = []
    for box in sorted(observations, key=lambda b: b["x"]):
        if box["h"] < 0.012 or not re.search("[A-Za-z]", box["text"]):
            continue
        for prev in reversed(lines):
            gap = box["x"] - prev["x"] - prev["w"]
            if -0.003 <= gap < 0.019 and abs(box["y"] - prev["y"]) < 0.009:
                join_box(prev, box)
                break
        else:
            lines.append(dict(box))
    blocks = []
    for line in sorted(lines, key=lambda b: b["y"]):
        text = line["text"].strip()
        if re.fullmatch(r"[XVxv✓✗ ]+", text) or re.search(
            r"watching prerecorded content|return to our live event", text, re.I
        ):
            continue
        if (
            text.lower() in {"pdf", "html", "css", "api", "url"}
            or "scripts/" in text
            or len(text) < 2
            or re.search(
                r"\.\s*md\b|https?://|\w+/\w+|[{};]|^\s*(?:import |def |const |class |//)|[\w-]+\.(?:md|js|py|ts)\b|\w+/$",
                text,
            )
        ):
            continue
        for prev in reversed(blocks):
            gap = line["y"] - prev["y"] - prev["h"]
            if (
                abs(line["x"] - prev["x"]) < 0.012
                and -0.004 < gap < line["h"] * 0.59
                and 0.71 < line["h"] / prev["line"] < 1.32
                and len(prev["text"]) < 185
                and not prev["text"].endswith((".", "!", "?"))
                and not re.match(r"^[-•*]", text)
            ):
                join_box(prev, line)
                break
        else:
            blocks.append(dict(line, line=line["h"]))
    return sorted(blocks, key=lambda b: (round(b["y"] / 0.025), b["x"]))[:72]


class Engine:
    def __init__(self):
        import ctranslate2
        import sentencepiece
        import opencc

        folder = DATA / "model"
        self.source = sentencepiece.SentencePieceProcessor(
            model_file=str(folder / "source.spm")
        )
        self.target = sentencepiece.SentencePieceProcessor(
            model_file=str(folder / "target.spm")
        )
        self.translator = ctranslate2.Translator(
            str(folder), compute_type="int8", intra_threads=4
        )
        self.cc = opencc.OpenCC("t2s")
        self.db = sqlite3.connect(DATA / "cache.sqlite", check_same_thread=False)
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS cache (id TEXT PRIMARY KEY, data TEXT)"
        )
        lex = Path(__file__).with_name("glossary.json")
        self.lex = json.loads(lex.read_text())
        custom = DATA / "glossary.json"
        if custom.exists():
            self.lex.update(json.loads(custom.read_text()))
        self.version = VERSION.encode() + json.dumps(self.lex).encode()

    def scan(self, image, *, cache=True):
        with LOCK:
            key = hashlib.sha256(self.version + image).hexdigest()
            hit = self.db.execute(
                "SELECT data FROM cache WHERE id=?", (key,)
            ).fetchone()
            if hit:
                return json.loads(hit[0])
            raw = subprocess.run(
                [DATA / "ocr"], input=image, capture_output=True, check=True, timeout=20
            )
            blocks = layout(json.loads(raw.stdout))
            todo = []
            for b in blocks:
                b["zh"] = self.lex.get(b["text"].lower())
                if not b["zh"]:
                    todo.append(b)
            if todo:
                tokens = [
                    self.source.encode(b["text"], out_type=str) + ["</s>"] for b in todo
                ]
                results = self.translator.translate_batch(
                    tokens, beam_size=3, max_decoding_length=115, no_repeat_ngram_size=4
                )
                for box, output in zip(todo, results):
                    s = self.cc.convert(
                        self.target.decode(output.hypotheses[0])
                    ).strip()
                    if re.search(r"\bagents?\b", box["text"], re.I):
                        s = re.sub("代理人?|特工|经纪人", "智能体", s)
                    s = (
                        s.replace("智能体智能体", "智能体")
                        .replace("届会", "会话")
                        .replace("每届", "每次会话")
                    )
                    box["zh"] = s or box["text"]
            blocks = [b for b in blocks if b["zh"].lower() != b["text"].lower()]
            if not cache:
                return blocks
            with self.db:
                self.db.execute(
                    "INSERT OR REPLACE INTO cache VALUES (?,?)",
                    (key, json.dumps(blocks, ensure_ascii=False)),
                )
                self.db.execute(
                    "DELETE FROM cache WHERE rowid <= (SELECT MAX(rowid)-4000 FROM cache)"
                )
            return blocks
