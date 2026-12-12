"""好みの件数の要約(フェーズ2 段3。詳細設計 7.6、REQ-F-19)。ロールは netacho_feed(関数 pref_summary の実行だけ)。

- pref-summary:DB の関数 pref_summary(30) の結果を、--data-dir の下の prefs/summary.json に書く
- 中身は件数だけ(ジャンル別・タグ別)。記事の id・題・日付・利用者の id は DB の関数が返さない。ここでも形を確かめ、
  決まったキーと「文字 → 整数」の組だけを書く
- タグは外から来た記事をもとにした文字なので、配信タスク(AI)に渡す前に、短い語の形(英数字・かな・漢字と
  空白・- . + # _ / ・)で 32 文字までのものだけを残す。合わないタグは捨て、数だけを要約に出す(名前は出さない)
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
TMP_NAME = ".summary.json.tmp"
DAYS = 30
MAX_KEYS = 50
GENRE_RE = re.compile(r"[a-z0-9][a-z0-9-]{0,39}")
# 文や指示の形(: や引用符、括弧、句読点)を通さない。\w は使わない(全角の記号などにも合うため)
TAG_RE = re.compile(r"[0-9A-Za-z\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff・ー][0-9A-Za-z\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff・ー .+#_/-]{0,31}")
GROUPS = ("saved", "opened")
DATE_RE = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")


class PrefError(Exception):
    """決まりの番号だけを持つ失敗(終了コード 2)。"""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


def fetch(conn: psycopg.Connection[Any], days: int = DAYS, dropped: Dropped | None = None) -> dict[str, Any]:
    """関数を呼んで、結果の形を確かめる。"""
    try:
        with conn.transaction():
            row = conn.execute("select public.pref_summary(%s)", (days,)).fetchone()
    except psycopg.Error:
        raise DbError("E-DB-QUERY") from None
    if row is None:
        raise PrefError("E-PREF-ROW")
    return check(row[0], dropped)


@dataclass
class Dropped:
    tags: int = 0  # 形に合わずに捨てたタグの数(名前は持たない)


def _counts(value: Any, key_re: re.Pattern[str], dropped: Dropped | None) -> dict[str, int]:
    """「名前 → 件数」を確かめる。名前が形に合わないとき、dropped があれば捨てて数え、無ければ E-PREF-ROW。"""
    if not isinstance(value, dict) or len(value) > MAX_KEYS:
        raise PrefError("E-PREF-ROW")
    out: dict[str, int] = {}
    for k, v in value.items():
        if isinstance(v, bool) or not isinstance(v, int) or v < 0 or not isinstance(k, str):
            raise PrefError("E-PREF-ROW")
        if key_re.fullmatch(k) is None:
            if dropped is None:
                raise PrefError("E-PREF-ROW")
            dropped.tags += 1
            continue
        out[k] = v
    # 件数の多い順、同じ数は名前の順(毎日の差分を小さくする)
    return dict(sorted(out.items(), key=lambda kv: (-kv[1], kv[0])))


def check(value: Any, dropped: Dropped | None = None) -> dict[str, Any]:
    """DB の結果を、決まったキーだけの形にする(合わなければ E-PREF-ROW。形に合わないタグは捨てる)。"""
    drop = dropped if dropped is not None else Dropped()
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
        out[group] = {"genres": _counts(g["genres"], GENRE_RE, None), "tags": _counts(g["tags"], TAG_RE, drop)}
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
        # 一時のファイルに書いてから置き換える(途中で失敗しても、中身が半分のファイルを残さない)
        try:
            os.unlink(TMP_NAME, dir_fd=dfd)
        except FileNotFoundError:
            pass
        fd = os.open(TMP_NAME, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o644, dir_fd=dfd)
        with os.fdopen(fd, "wb") as f:
            f.write(data)
        os.replace(TMP_NAME, FILE_NAME, src_dir_fd=dfd, dst_dir_fd=dfd)
    except OSError:
        raise PrefError("E-PREF-WRITE") from None
    finally:
        os.close(dfd)
    return f"{PREFS_DIR}/{FILE_NAME}"
