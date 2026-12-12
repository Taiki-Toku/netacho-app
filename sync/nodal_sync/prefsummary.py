"""好みの件数の要約(フェーズ2 段3。詳細設計 7.6、REQ-F-19)。ロールは netacho_feed(関数 pref_summary の実行だけ)。

- pref-summary:DB の関数 pref_summary(30) の結果を、--data-dir の下の prefs/summary.json に書く
- 中身は件数だけ(ジャンル別・タグ別)。記事の id・題・日付・利用者の id は DB の関数が返さない。ここでも形を確かめ、
  決まったキーと「文字 → 整数」の組だけを書く
- 中身が同じなら書き換えない(コミットを増やさない)。git の操作はしない(ワークフローが行う)
- 書くのは prefs/summary.json だけ。prefs/ やファイルがリンクなら書かない
"""

from __future__ import annotations

import json
import os
import re
import stat
from dataclasses import dataclass
from typing import Any

import psycopg

from .db import DbError

PREFS_DIR = "prefs"
FILE_NAME = "summary.json"
DAYS = 30
MAX_KEY_LEN = 100
MAX_KEYS = 50
GROUPS = ("saved", "opened")
DATE_RE = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")


class PrefError(Exception):
    """決まりの番号だけを持つ失敗(終了コード 2)。"""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


@dataclass
class Result:
    path: str | None  # 書いたファイル(prefs/summary.json)。同じ中身で書かなかったら None
    genres: int  # 保存・開いたのジャンルの数(要約用。中身は出さない)
    tags: int


def fetch(conn: psycopg.Connection[Any], days: int = DAYS) -> dict[str, Any]:
    """関数を呼んで、結果の形を確かめる。"""
    try:
        with conn.transaction():
            row = conn.execute("select public.pref_summary(%s)", (days,)).fetchone()
    except psycopg.Error:
        raise DbError("E-DB-QUERY") from None
    if row is None:
        raise PrefError("E-PREF-ROW")
    return check(row[0])


def _counts(value: Any) -> dict[str, int]:
    if not isinstance(value, dict) or len(value) > MAX_KEYS:
        raise PrefError("E-PREF-ROW")
    out: dict[str, int] = {}
    for k, v in value.items():
        if (not isinstance(k, str) or not 0 < len(k) <= MAX_KEY_LEN or any(ord(ch) < 0x20 for ch in k)
                or isinstance(v, bool) or not isinstance(v, int) or v < 0):
            raise PrefError("E-PREF-ROW")
        out[k] = v
    # 件数の多い順、同じ数は名前の順(毎日の差分を小さくする)
    return dict(sorted(out.items(), key=lambda kv: (-kv[1], kv[0])))


def check(value: Any) -> dict[str, Any]:
    """DB の結果を、決まったキーだけの形にする(合わなければ E-PREF-ROW)。"""
    if not isinstance(value, dict) or set(value) != {"version", "days", "until", *GROUPS}:
        raise PrefError("E-PREF-ROW")
    if value["version"] != 1 or value["days"] != DAYS:
        raise PrefError("E-PREF-ROW")
    until = value["until"]
    if not isinstance(until, str) or DATE_RE.fullmatch(until) is None:
        raise PrefError("E-PREF-ROW")
    out: dict[str, Any] = {"version": 1, "days": DAYS, "until": until}
    for group in GROUPS:
        g = value[group]
        if not isinstance(g, dict) or set(g) != {"genres", "tags"}:
            raise PrefError("E-PREF-ROW")
        out[group] = {"genres": _counts(g["genres"]), "tags": _counts(g["tags"])}
    return out


def render(summary: dict[str, Any]) -> bytes:
    return (json.dumps(summary, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


def _open_prefs_dir(data_dir: str) -> int:
    """prefs/ を作って O_DIRECTORY|O_NOFOLLOW で開く(リンクなら OSError。feeddigest と同じ作り)。"""
    base = os.open(os.path.normpath(data_dir), os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        try:
            os.mkdir(PREFS_DIR, dir_fd=base)
        except FileExistsError:
            pass
        return os.open(PREFS_DIR, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=base)
    finally:
        os.close(base)


def write_file(data_dir: str, summary: dict[str, Any]) -> str | None:
    """prefs/summary.json を書く。同じ中身なら書かずに None を返す。"""
    try:
        if not stat.S_ISDIR(os.lstat(os.path.normpath(data_dir)).st_mode):
            raise PrefError("E-ARGS-DATA-DIR")
    except OSError:
        raise PrefError("E-ARGS-DATA-DIR") from None
    data = render(summary)
    try:
        dfd = _open_prefs_dir(data_dir)
    except OSError:
        raise PrefError("E-PREF-WRITE") from None
    try:
        try:
            st: os.stat_result | None = os.stat(FILE_NAME, dir_fd=dfd, follow_symlinks=False)
        except FileNotFoundError:
            st = None
        if st is not None:
            if not stat.S_ISREG(st.st_mode):
                raise PrefError("E-PREF-WRITE")  # フォルダ・リンクは消さずに止まる
            fd = os.open(FILE_NAME, os.O_RDONLY | os.O_NOFOLLOW, dir_fd=dfd)
            with os.fdopen(fd, "rb") as f:
                if f.read(len(data) + 1) == data:
                    return None
            os.unlink(FILE_NAME, dir_fd=dfd)
        fd = os.open(FILE_NAME, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o644, dir_fd=dfd)
        with os.fdopen(fd, "wb") as f:
            f.write(data)
    except OSError:
        raise PrefError("E-PREF-WRITE") from None
    finally:
        os.close(dfd)
    return f"{PREFS_DIR}/{FILE_NAME}"
