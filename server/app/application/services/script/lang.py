"""AetherScript parser, a line-for-line port of client/chart-engine/script/lang.ts.

The same script text runs on the chart (TypeScript) and over the whole market here
(numpy). Keep the two in step: tests/test_script_engine.py checks both agree."""

from __future__ import annotations

import re
from dataclasses import dataclass


class ScriptError(Exception):
    def __init__(self, message: str, pos: int) -> None:
        super().__init__(message)
        self.pos = pos


def line_col(src: str, pos: int) -> tuple[int, int]:
    before = src[: max(0, pos)]
    line = before.count("\n") + 1
    return line, pos - before.rfind("\n")


# ---- syntax tree -------------------------------------------------------------------


@dataclass(slots=True)
class Num:
    v: float


@dataclass(slots=True)
class Str:
    v: str


@dataclass(slots=True)
class Bool:
    v: bool


@dataclass(slots=True)
class Id:
    name: str
    pos: int


@dataclass(slots=True)
class Call:
    name: str
    args: list
    named: dict
    pos: int


@dataclass(slots=True)
class Index:
    target: object
    offset: object
    pos: int


@dataclass(slots=True)
class Unary:
    op: str
    arg: object
    pos: int


@dataclass(slots=True)
class Bin:
    op: str
    left: object
    right: object
    pos: int


@dataclass(slots=True)
class Ternary:
    cond: object
    a: object
    b: object
    pos: int


@dataclass(slots=True)
class Stmt:
    kind: str  # "assign" | "expr"
    expr: object
    pos: int
    name: str | None = None


@dataclass(slots=True)
class _Tok:
    k: str
    v: str
    pos: int


OPS = [">=", "<=", "==", "!=", "+", "-", "*", "/", "%", ">", "<", "=", "(", ")", "[", "]", ",", "?", ":", ";"]
_NUM = re.compile(r"\d*\.?\d+(e[+-]?\d+)?", re.I)
_ID = re.compile(r"[A-Za-z_][A-Za-z0-9_.]*")
_HEX = re.compile(r"#[0-9a-f]{6}", re.I)
DIGITS = "0123456789"
ID_START = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_"


def _lex(src: str) -> list[_Tok]:
    out: list[_Tok] = []
    i = 0
    depth = 0
    n = len(src)
    while i < n:
        c = src[i]
        if c == "/" and src[i + 1 : i + 2] == "/":
            while i < n and src[i] != "\n":
                i += 1
            continue
        if c == "\n":
            if depth == 0:
                out.append(_Tok("nl", "\n", i))
            i += 1
            continue
        if c.isspace():
            i += 1
            continue
        if c in DIGITS or (c == "." and src[i + 1 : i + 2] in DIGITS and src[i + 1 : i + 2] != ""):
            m = _NUM.match(src, i)
            out.append(_Tok("num", m.group(0), i))
            i = m.end()
            continue
        if c in "\"'":
            j = i + 1
            while j < n and src[j] != c and src[j] != "\n":
                j += 1
            if j >= n or src[j] != c:
                raise ScriptError("Unclosed string", i)
            out.append(_Tok("str", src[i + 1 : j], i))
            i = j + 1
            continue
        if c == "#" and _HEX.match(src, i):
            out.append(_Tok("str", src[i : i + 7], i))
            i += 7
            continue
        if c in ID_START:
            m = _ID.match(src, i)
            out.append(_Tok("id", m.group(0), i))
            i = m.end()
            continue
        op = next((o for o in OPS if src.startswith(o, i)), None)
        if op is None:
            raise ScriptError(f'Unexpected character "{c}"', i)
        if op in "([":
            depth += 1
        if op in ")]":
            depth = max(0, depth - 1)
        out.append(_Tok("nl" if op == ";" else "op", op, i))
        i += len(op)
    out.append(_Tok("eof", "", n))
    return out


def parse(src: str) -> list[Stmt]:
    toks = _lex(src)
    p = 0

    def peek() -> _Tok:
        return toks[p]

    def nxt() -> _Tok:
        nonlocal p
        t = toks[p]
        p += 1
        return t

    def is_op(v: str) -> bool:
        return peek().k == "op" and peek().v == v

    def is_word(v: str) -> bool:
        return peek().k == "id" and peek().v == v

    def expect(v: str) -> _Tok:
        if not is_op(v):
            raise ScriptError(f'Expected "{v}"', peek().pos)
        return nxt()

    def primary():
        tk = nxt()
        if tk.k == "num":
            return Num(float(tk.v))
        if tk.k == "str":
            return Str(tk.v)
        if tk.k == "op" and tk.v == "(":
            e = expr()
            expect(")")
            return e
        if tk.k == "id":
            if tk.v in ("true", "false"):
                return Bool(tk.v == "true")
            if is_op("("):
                nxt()
                args: list = []
                named: dict = {}
                while not is_op(")"):
                    if peek().k == "id" and toks[p + 1].k == "op" and toks[p + 1].v == "=":
                        name = nxt().v
                        nxt()
                        named[name] = expr()
                    else:
                        if named:
                            raise ScriptError("Positional argument after a named one", peek().pos)
                        args.append(expr())
                    if not is_op(","):
                        break
                    nxt()
                expect(")")
                return Call(tk.v, args, named, tk.pos)
            return Id(tk.v, tk.pos)
        raise ScriptError("Unexpected end of script" if tk.k == "eof" else f'Unexpected "{tk.v}"', tk.pos)

    def postfix():
        e = primary()
        while is_op("["):
            pos = nxt().pos
            off = expr()
            expect("]")
            e = Index(e, off, pos)
        return e

    def unary():
        if is_op("-"):
            pos = nxt().pos
            return Unary("-", unary(), pos)
        if is_op("+"):
            nxt()
            return unary()
        return postfix()

    def binary(sub, ops: list[str], words: bool = False):
        def run():
            left = sub()
            while (peek().k == "id" if words else peek().k == "op") and peek().v in ops:
                tk = nxt()
                left = Bin(tk.v, left, sub(), tk.pos)
            return left

        return run

    mul = binary(unary, ["*", "/", "%"])
    add = binary(mul, ["+", "-"])
    cmp = binary(add, [">", "<", ">=", "<=", "==", "!="])

    def not_():
        if is_word("not"):
            pos = nxt().pos
            return Unary("not", not_(), pos)
        return cmp()

    and_ = binary(not_, ["and"], True)
    or_ = binary(and_, ["or"], True)

    def expr():
        cond = or_()
        if not is_op("?"):
            return cond
        pos = nxt().pos
        a = expr()
        expect(":")
        return Ternary(cond, a, expr(), pos)

    out: list[Stmt] = []
    while peek().k != "eof":
        if peek().k == "nl":
            nxt()
            continue
        start = peek()
        if start.k == "id" and toks[p + 1].k == "op" and toks[p + 1].v == "=":
            nxt()
            nxt()
            out.append(Stmt("assign", expr(), start.pos, start.v))
        else:
            out.append(Stmt("expr", expr(), start.pos))
        end = peek()
        if end.k not in ("nl", "eof"):
            raise ScriptError(f'Unexpected "{end.v}" — one statement per line', end.pos)
    return out
