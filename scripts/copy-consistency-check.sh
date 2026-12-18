#!/usr/bin/env bash
# copy-consistency-check — G08「三处文案口径一致」可执行门禁（README / 商店首屏 / 安装器 / 活文档）
#
# 规则C1：真源解析 fail-closed —— 只读解析四份真源，任一份解析不出即 FAIL 并点名文档，
#         禁止静默回退硬编码；EXPECT 常量只用于与解析结果交叉断言（口径变更须同步本脚本）。
#           · docs/PLUGIN-CATALOG.md §6.1 两个名单表（生产级 19 / 基础级 3，合计产品插件 22）
#           · docs/FEATURE-PARITY.md 口径行（覆盖 25 项能力域；分项 22+3 须自洽）
#           · ../kore-plugins/presets/*.json（8 类场景预设，须为合法 JSON 且有 id）
#           · ../kore-plugin-* 仓目录数（27 个插件仓库）
# 规则C2：表述断言 —— 扫描目标中「N 项能力域 / N 项生产级 / N 项基础级 / N 个产品插件 /
#         N 类场景预设 / N 个插件仓库」必须等于真源；仓库名词覆盖 7 种形态：
#         中文「N 个插件仓库 / N 个插件仓 / N 个独立插件仓 / N 个插件里」+ DETAIL 六语种
#         （de/eigenständige Plugin-Repositories、en/independent plugin repositories、
#         es/repositorios de plugins independientes、fr/dépôts de plugins indépendants、
#         pt/repositorios de plugins independentes、ru/независимых репозитория плагинов），
#         区间写法（18–22 / 18 à 22）端点必须都等于真源。命中旧口径
#         （12 生产级 / 8 基础级 / 18–22 个插件仓库 / 22 项能力域——12 / 23 产品）即 FAIL，逐条给 file:line。
# 规则C3：目标缺失 —— README / AGENTS / DETAIL / RESOURCE-MODEL / settings / store / plugins-view /
#         market / install*.sh 缺失记 SKIP 并计数，不 FAIL，但必须打印缺失路径（避免「扫了个寂寞」还全绿）。
# 规则C4：--self-test —— 临时目录复制真源与目标：干净副本断言 exit 0；逐项注入漂移
#         （12 项生产级 / 8 项基础级 / 18–22 个插件仓库 / 22 项能力域——12 / 23 个产品插件 /
#         9 类场景预设 / store.js 内漂移 / AGENTS 区间 / DETAIL 译文 / RESOURCE-MODEL 个插件里 /
#         settings.js 产品数）断言 exit 非 0；真源缺失断言非 0；目标缺失断言 SKIP 且 exit 0；
#         历史文档（MILESTONE-* / PLAN / ADR）注入旧口径断言仍 exit 0（显式排除回写）。
#         自测通过=0，自测失败=1。
# 范围：README.md / AGENTS.md / docs/DETAIL*.md / docs/RESOURCE-MODEL.md / web/store.js /
#       web/plugins-view.js / web/settings.js / ../kore-plugins/market/index.html /
#       scripts/install*.sh。
# 显式排除（历史文档不回写，G-06 口径）：docs/MILESTONE-*.md（里程碑时点验收快照）、
#       docs/PLAN.md（历史规划快照）、docs/DECISIONS/*.md（ADR 只追加不重写，旧值/旧备选允许保留）；
#       这些文件里的旧口径按「历史文档不改」留痕，不纳入扫描目标。
# 真源只读：CATALOG / FEATURE-PARITY / presets / 插件仓目录均不修改。
# 退出码：0 无 FAIL（可有 WARN / SKIP）；1 有 FAIL（含真源解析失败）；2 参数错误。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export COPY_CHECK_DEFAULT_ROOT="$ROOT"
export COPY_CHECK_SCRIPT="$ROOT/scripts/copy-consistency-check.sh"

exec python3 - "$@" <<'PY'
# -*- coding: utf-8 -*-
"""G08 三处文案口径一致门禁（真源解析 + 目标扫描 + 自测）。"""

import glob
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

DEFAULT_ROOT = os.environ.get("COPY_CHECK_DEFAULT_ROOT") or os.path.dirname(
    os.path.dirname(os.path.abspath(__file__))
)
SCRIPT = os.environ.get("COPY_CHECK_SCRIPT") or os.path.join(
    DEFAULT_ROOT, "scripts", "copy-consistency-check.sh"
)

# 断言常量：只与真源解析结果交叉核对，解析失败绝不回退到这些值。
EXPECT = {
    "domains": 25,
    "prod": 19,
    "basic": 3,
    "product": 22,
    "presets": 8,
    "repos": 27,
}

PASS = 0
WARN = 0
SKIP = 0
FAIL = 0


def ok(msg):
    global PASS
    PASS += 1
    print("[OK] %s" % msg)


def warn(msg):
    global WARN
    WARN += 1
    print("[WARN] %s" % msg)


def skip(msg):
    global SKIP
    SKIP += 1
    print("[SKIP] %s" % msg)


def bad(msg):
    global FAIL
    FAIL += 1
    print("[FAIL] %s" % msg)


class TruthError(Exception):
    pass


def _read(path):
    try:
        with open(path, encoding="utf-8") as fh:
            return fh.read()
    except (OSError, UnicodeDecodeError) as exc:
        raise TruthError("%s 不可读（%s）" % (path, exc))


# ---------------- 真源解析 ----------------

def parse_catalog(root):
    """解析 CATALOG §6.1：两个名单表的插件 id（生产级 / 基础级）+ 产品插件口径。"""
    rel = "docs/PLUGIN-CATALOG.md"
    path = os.path.join(root, rel)
    if not os.path.isfile(path):
        raise TruthError("%s 不存在（%s）" % (rel, path))
    lines = _read(path).splitlines()
    start = None
    for i, line in enumerate(lines):
        if re.match(r"^###\s*6\.1\b", line):
            start = i
            break
    if start is None:
        raise TruthError("%s 未找到 §6.1 标题（### 6.1 深度等级）" % rel)
    end = len(lines)
    for j in range(start + 1, len(lines)):
        if re.match(r"^#{2,3}\s", lines[j]):
            end = j
            break
    section = lines[start:end]

    lists = {}
    declared = {}
    for label, key in (("生产级", "prod"), ("基础级", "basic")):
        row = None
        for line in section:
            if line.startswith("|") and ("**%s**" % label) in line:
                row = line
                break
        if row is None:
            raise TruthError("%s §6.1 未找到「%s」名单行" % (rel, label))
        cells = [c.strip() for c in row.strip().strip("|").split("|")]
        if len(cells) < 3:
            raise TruthError("%s §6.1「%s」名单行只有 %d 列" % (rel, label, len(cells)))
        try:
            declared[key] = int(cells[1])
        except ValueError:
            raise TruthError("%s §6.1「%s」数量列不是整数：%r" % (rel, label, cells[1]))
        ids = re.findall(r"`([a-z][a-z0-9-]*)`", cells[2])
        if not ids:
            raise TruthError("%s §6.1「%s」插件列为空" % (rel, label))
        if len(ids) != len(set(ids)):
            raise TruthError("%s §6.1「%s」插件列有重复 id" % (rel, label))
        if declared[key] != len(ids):
            raise TruthError(
                "%s §6.1「%s」数量列 %d != 名单 %d 个" % (rel, label, declared[key], len(ids))
            )
        lists[key] = ids

    overlap = set(lists["prod"]) & set(lists["basic"])
    if overlap:
        raise TruthError("%s §6.1 生产级/基础级名单重叠：%s" % (rel, ",".join(sorted(overlap))))

    heading = section[0]
    match = re.search(r"[（(]\s*(\d+)\s*生产级\s*/\s*(\d+)\s*基础级\s*[）)]", heading)
    if match is None:
        raise TruthError("%s §6.1 标题未含「N 生产级 / N 基础级」" % rel)
    if int(match.group(1)) != declared["prod"] or int(match.group(2)) != declared["basic"]:
        raise TruthError(
            "%s §6.1 标题 %s/%s 与名单行 %d/%d 不一致"
            % (rel, match.group(1), match.group(2), declared["prod"], declared["basic"])
        )

    note = None
    for line in section:
        if "个产品插件" in line:
            note = line
            break
    if note is None:
        raise TruthError("%s §6.1 未找到「N 个产品插件」口径澄清句" % rel)
    match = re.search(r"(\d+)\s*个产品插件", note)
    if match is None:
        raise TruthError("%s §6.1「N 个产品插件」口径澄清句解析失败" % rel)
    product = int(match.group(1))
    if product != declared["prod"] + declared["basic"]:
        raise TruthError(
            "%s §6.1 产品插件 %d != 生产级 %d + 基础级 %d"
            % (rel, product, declared["prod"], declared["basic"])
        )
    return {"prod": declared["prod"], "basic": declared["basic"], "product": product}


def parse_parity(root):
    """解析 FEATURE-PARITY 口径行：覆盖 N 项能力域。"""
    rel = "docs/FEATURE-PARITY.md"
    path = os.path.join(root, rel)
    if not os.path.isfile(path):
        raise TruthError("%s 不存在（%s）" % (rel, path))
    line = None
    for row in _read(path).splitlines():
        if "项能力域" in row and "覆盖" in row:
            line = row
            break
    if line is None:
        raise TruthError("%s 未找到「覆盖 N 项能力域」口径行" % rel)
    match = re.search(r"覆盖\s*\*{0,2}\s*(\d+)\s*项能力域", line)
    if match is None:
        raise TruthError("%s 口径行无法解析「覆盖 N 项能力域」" % rel)
    domains = int(match.group(1))
    splits = re.findall(r"(\d+)\s*项由(生产级|基础级)插件承载", line)
    if splits:
        total = sum(int(n) for n, _ in splits)
        if total != domains:
            raise TruthError(
                "%s 口径行分项 %d（%s）!= 能力域 %d"
                % (rel, total, "+".join(n for n, _ in splits), domains)
            )
    return {"domains": domains}


def parse_presets(root):
    """解析 ../kore-plugins/presets/*.json 数量（每个须为合法 JSON 且含 id）。"""
    parent = os.path.dirname(os.path.abspath(root))
    pdir = os.path.join(parent, "kore-plugins", "presets")
    if not os.path.isdir(pdir):
        raise TruthError("../kore-plugins/presets/ 不存在（%s）" % pdir)
    files = sorted(glob.glob(os.path.join(pdir, "*.json")))
    if not files:
        raise TruthError("../kore-plugins/presets/ 下没有 *.json")
    for path in files:
        try:
            with open(path, encoding="utf-8") as fh:
                data = json.load(fh)
        except (OSError, UnicodeDecodeError, ValueError) as exc:
            raise TruthError("../kore-plugins/presets/%s 不是合法 JSON（%s）" % (os.path.basename(path), exc))
        if not isinstance(data, dict) or not isinstance(data.get("id"), str) or not data.get("id"):
            raise TruthError("../kore-plugins/presets/%s 缺少字符串 id" % os.path.basename(path))
    return {"presets": len(files)}


def parse_repos(root):
    """解析 ../kore-plugin-* 仓目录数量。"""
    parent = os.path.dirname(os.path.abspath(root))
    repos = [p for p in glob.glob(os.path.join(parent, "kore-plugin-*")) if os.path.isdir(p)]
    if not repos:
        raise TruthError("../kore-plugin-* 仓目录不存在或为空（%s）" % parent)
    return {"repos": len(repos)}


# ---------------- 目标扫描 ----------------

NUM = r"(?<![\d.])(\d+)(?![\d.])"
# 插件仓库名词的 7 种形态：中文（含「独立」形容词 / 「插件仓」简称 / 「N 个插件里」）+
# DETAIL 六语种——旧口径「18–22」就藏在这些译文的数字里，只扫中文会漏。
REPO_NOUN = (
    r"(?:个\s*(?:独立\s*)?插件仓(?:库)?"
    r"|个\s*插件里"
    r"|independent\s+plugin\s+repositories"
    r"|eigenständige\s+Plugin-Repositories"
    r"|repositorios\s+de\s+plugins\s+(?:independientes|independentes)"
    r"|dépôts\s+de\s+plugins\s+indépendants"
    r"|независимых\s+репозитори[а-яё]*\s+плагинов)"
)
# 区间形态（18–22 / 18 à 22）单独判，端点必须都等于真源；区间内的单值不再重复判。
REPO_RANGE_RE = re.compile(
    r"(?<![\d.])(\d+)\s*(?:[–—~～－至-]|à|to)\s*(\d+)(?![\d.])\s*" + REPO_NOUN
)
REPO_RE = re.compile(r"(?<![\d.])(\d+)\s*" + REPO_NOUN)
LINE_CHECKS = [
    (re.compile(NUM + r"\s*(?:项|个)?\s*能力域"), "domains", "能力域"),
    (re.compile(NUM + r"\s*(?:项|个)?\s*生产级"), "prod", "生产级"),
    (re.compile(NUM + r"\s*(?:项|个)?\s*基础级"), "basic", "基础级"),
    (re.compile(NUM + r"\s*个?\s*产品(?:插件)?"), "product", "产品插件"),
    (re.compile(NUM + r"\s*(?:类|个)\s*场景预设"), "presets", "场景预设"),
]


# 显式排除（历史文档不回写）：MILESTONE-* 是里程碑时点验收快照、PLAN 是历史规划快照、
# DECISIONS/*.md 是 ADR（只追加不重写，旧值与旧备选允许保留）。它们不参与本轮口径扫描，
# 避免把「当时正确、现在过时」的历史记录当漂移；若未来 target 列表误加，这里直接剥离。
EXCLUDED_RE = re.compile(r"^docs/(?:MILESTONE-[^/]+\.md|PLAN\.md|DECISIONS/.+\.md)$")
EXCLUDED_NOTE = (
    "[INFO] 显式排除历史文档（不回写旧口径）：docs/MILESTONE-*.md / docs/PLAN.md / "
    "docs/DECISIONS/*.md（ADR 只追加不重写）"
)


def collect_targets(root):
    targets = [
        ("README.md", os.path.join(root, "README.md")),
        ("AGENTS.md", os.path.join(root, "AGENTS.md")),
        ("docs/RESOURCE-MODEL.md", os.path.join(root, "docs", "RESOURCE-MODEL.md")),
        ("web/store.js", os.path.join(root, "web", "store.js")),
        ("web/plugins-view.js", os.path.join(root, "web", "plugins-view.js")),
        ("web/settings.js", os.path.join(root, "web", "settings.js")),
        (
            "../kore-plugins/market/index.html",
            os.path.join(root, "..", "kore-plugins", "market", "index.html"),
        ),
    ]
    for path in sorted(glob.glob(os.path.join(root, "docs", "DETAIL*.md"))):
        targets.append(("docs/" + os.path.basename(path), path))
    for path in sorted(glob.glob(os.path.join(root, "scripts", "install*.sh"))):
        targets.append(("scripts/" + os.path.basename(path), path))
    kept = []
    for display, path in targets:
        if EXCLUDED_RE.match(display):
            skip("历史文档显式排除（不判定漂移）：%s" % display)
            continue
        kept.append((display, path))
    return kept


def check_line(display, lineno, line, truth):
    findings = []
    matched = set()
    range_spans = []
    for match in REPO_RANGE_RE.finditer(line):
        range_spans.append(match.span())
        matched.add("repos")
        low, high = int(match.group(1)), int(match.group(2))
        if low != truth["repos"] or high != truth["repos"]:
            findings.append(
                "%s:%d 「%s」区间端点必须都等于真源 %d（插件仓库）"
                % (display, lineno, match.group(0), truth["repos"])
            )
    for match in REPO_RE.finditer(line):
        if any(start <= match.start() < end for start, end in range_spans):
            continue
        matched.add("repos")
        value = int(match.group(1))
        if value != truth["repos"]:
            findings.append(
                "%s:%d 「%s」= %d != 真源 %d（插件仓库）"
                % (display, lineno, match.group(0), value, truth["repos"])
            )
    for pattern, key, label in LINE_CHECKS:
        for match in pattern.finditer(line):
            if any(start <= match.start() < end for start, end in range_spans):
                continue
            matched.add(key)
            value = int(match.group(1))
            if value != truth[key]:
                findings.append(
                    "%s:%d 「%s」= %d != 真源 %d（%s）"
                    % (display, lineno, match.group(0), value, truth[key], label)
                )
    return findings, matched


def run_check(root):
    root = os.path.abspath(root)
    print("copy-consistency-check root: %s" % root)
    print(EXCLUDED_NOTE)

    truth = {}
    parse_errors = []
    for parser in (parse_catalog, parse_parity, parse_presets, parse_repos):
        try:
            truth.update(parser(root))
        except TruthError as exc:
            parse_errors.append(str(exc))
    if parse_errors:
        for message in parse_errors:
            bad("真源解析失败：%s（fail-closed，不使用硬编码兜底）" % message)
        print("\ncopy-consistency-check: %d pass, %d warn, %d skip, %d fail" % (PASS, WARN, SKIP, FAIL))
        return 1

    ok(
        "真源 CATALOG §6.1：生产级 %d / 基础级 %d / 产品插件 %d（标题、名单行、澄清句自洽）"
        % (truth["prod"], truth["basic"], truth["product"])
    )
    ok("真源 FEATURE-PARITY 口径行：覆盖 %d 项能力域" % truth["domains"])
    ok("真源 presets：%d 类场景预设（../kore-plugins/presets/*.json）" % truth["presets"])
    ok("真源插件仓：%d 个 kore-plugin-* 目录" % truth["repos"])

    mismatches = []
    for key, label in (
        ("domains", "能力域"),
        ("prod", "生产级"),
        ("basic", "基础级"),
        ("product", "产品插件"),
        ("presets", "场景预设"),
        ("repos", "插件仓库"),
    ):
        if truth[key] != EXPECT[key]:
            mismatches.append("%s 真源 %d != 断言常量 %d" % (label, truth[key], EXPECT[key]))
    if mismatches:
        for message in mismatches:
            bad("常量交叉断言失败：%s（口径已变更，须同步本脚本 EXPECT 与文案）" % message)
    else:
        ok(
            "常量交叉断言：%d/%d/%d/%d/%d/%d 与真源一致（常量仅交叉核对，不参与兜底）"
            % (
                EXPECT["domains"],
                EXPECT["prod"],
                EXPECT["basic"],
                EXPECT["product"],
                EXPECT["presets"],
                EXPECT["repos"],
            )
        )

    hits = {key: 0 for key in ("domains", "prod", "basic", "product", "presets", "repos")}
    scanned = 0
    for display, path in collect_targets(root):
        if not os.path.isfile(path):
            skip("目标缺失：%s（跳过，不 FAIL）" % display)
            continue
        try:
            with open(path, encoding="utf-8") as fh:
                lines = fh.read().splitlines()
        except (OSError, UnicodeDecodeError) as exc:
            bad("目标不可读：%s（%s）" % (display, exc))
            continue
        scanned += 1
        for lineno, line in enumerate(lines, 1):
            findings, matched = check_line(display, lineno, line, truth)
            for message in findings:
                bad(message)
            for key in matched:
                hits[key] += 1
        ok("扫描完成：%s（%d 行）" % (display, len(lines)))

    if scanned == 0:
        warn("没有任何扫描目标存在（全部 SKIP）——本次未校验任何文案")
    for key, label in (
        ("domains", "能力域"),
        ("prod", "生产级"),
        ("basic", "基础级"),
        ("product", "产品插件"),
        ("presets", "场景预设"),
        ("repos", "插件仓库"),
    ):
        if hits[key] == 0:
            warn("扫描目标中未出现「%s」口径（不是 FAIL；但该文案已被删空时门禁等于空转）" % label)

    print("\ncopy-consistency-check: %d pass, %d warn, %d skip, %d fail" % (PASS, WARN, SKIP, FAIL))
    return 1 if FAIL > 0 else 0


# ---------------- 自测 ----------------

def _make_fixture(real_root, base):
    """在 base 下构造与真实仓库同构的只读夹具（真源 + 目标 + 仓目录名）。"""
    kore = os.path.join(base, "kore")
    for sub in ("docs", "web", "scripts"):
        os.makedirs(os.path.join(kore, sub), exist_ok=True)
    parent = os.path.dirname(os.path.abspath(real_root))

    repo_names = [
        os.path.basename(p)
        for p in glob.glob(os.path.join(parent, "kore-plugin-*"))
        if os.path.isdir(p)
    ]
    if not repo_names:
        index = os.path.join(parent, "kore-plugins", "index", "plugins.json")
        try:
            with open(index, encoding="utf-8") as fh:
                repo_names = ["kore-plugin-" + item["id"] for item in json.load(fh)]
        except (OSError, ValueError, KeyError, TypeError) as exc:
            raise RuntimeError(
                "无法构造自测夹具：真实 ../kore-plugin-* 为空且索引不可读（%s: %s）" % (index, exc)
            )
    for name in repo_names:
        os.makedirs(os.path.join(base, name), exist_ok=True)

    for rel in (
        "docs/PLUGIN-CATALOG.md",
        "docs/FEATURE-PARITY.md",
        "README.md",
        "AGENTS.md",
        "docs/RESOURCE-MODEL.md",
        "web/store.js",
        "web/plugins-view.js",
        "web/settings.js",
    ):
        src = os.path.join(real_root, rel)
        if not os.path.isfile(src):
            raise RuntimeError("无法构造自测夹具：真实目标/真源缺失 %s" % rel)
        shutil.copy2(src, os.path.join(kore, rel))

    detail_docs = sorted(glob.glob(os.path.join(real_root, "docs", "DETAIL*.md")))
    if not detail_docs:
        raise RuntimeError("无法构造自测夹具：真实 docs/DETAIL*.md 不存在")
    for src in detail_docs:
        shutil.copy2(src, os.path.join(kore, "docs", os.path.basename(src)))

    installs = glob.glob(os.path.join(real_root, "scripts", "install*.sh"))
    if not installs:
        raise RuntimeError("无法构造自测夹具：真实 scripts/install*.sh 不存在")
    for src in installs:
        shutil.copy2(src, os.path.join(kore, "scripts", os.path.basename(src)))

    pdir = os.path.join(parent, "kore-plugins", "presets")
    if not os.path.isdir(pdir):
        raise RuntimeError("无法构造自测夹具：真实 ../kore-plugins/presets/ 不存在")
    dst_presets = os.path.join(base, "kore-plugins", "presets")
    os.makedirs(dst_presets, exist_ok=True)
    for src in sorted(glob.glob(os.path.join(pdir, "*.json"))):
        shutil.copy2(src, dst_presets)

    market = os.path.join(parent, "kore-plugins", "market", "index.html")
    if not os.path.isfile(market):
        raise RuntimeError("无法构造自测夹具：真实 ../kore-plugins/market/index.html 不存在")
    dst_market = os.path.join(base, "kore-plugins", "market")
    os.makedirs(dst_market, exist_ok=True)
    shutil.copy2(market, os.path.join(dst_market, "index.html"))
    return kore


def _run_checker(root):
    proc = subprocess.run(
        ["bash", SCRIPT, "--root", root], capture_output=True, text=True
    )
    return proc.returncode, (proc.stdout or "") + (proc.stderr or "")


def _append(path, text):
    with open(path, "a", encoding="utf-8") as fh:
        fh.write(text)


def _write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(text)


def _write_history_drift(root):
    """在夹具里给 MILESTONE / PLAN / ADR 写入旧口径：它们被显式排除，必须仍 exit 0。"""
    for rel in (
        "docs/MILESTONE-M1.md",
        "docs/PLAN.md",
        "docs/DECISIONS/0013-demo.md",
    ):
        _write(
            os.path.join(root, rel),
            "历史快照（显式排除，不回写）：18–22 个插件仓库。\n",
        )


def selftest():
    real_root = DEFAULT_ROOT
    tmp = tempfile.mkdtemp(prefix="kore-copy-selftest-")
    failed = 0
    cases = [
        ("clean", None, True, [", 0 fail"]),
        (
            "drift-prod",
            lambda root: _append(os.path.join(root, "README.md"), "\n自测漂移：12 项生产级。\n"),
            False,
            ["README.md", "12", "生产级"],
        ),
        (
            "drift-basic",
            lambda root: _append(os.path.join(root, "README.md"), "\n自测漂移：8 项基础级。\n"),
            False,
            ["8", "基础级"],
        ),
        (
            "drift-repo-range",
            lambda root: _append(os.path.join(root, "README.md"), "\n自测漂移：18–22 个插件仓库。\n"),
            False,
            ["18–22 个插件仓库", "24"],
        ),
        (
            "drift-domains-legacy",
            lambda root: _append(
                os.path.join(root, "README.md"), "\n自测漂移：22 项能力域——12 项生产级。\n"
            ),
            False,
            ["12 项生产级"],
        ),
        (
            "drift-product",
            lambda root: _append(os.path.join(root, "README.md"), "\n自测漂移：23 个产品插件。\n"),
            False,
            ["23 个产品插件", "20"],
        ),
        (
            "drift-presets",
            lambda root: _append(os.path.join(root, "README.md"), "\n自测漂移：9 类场景预设。\n"),
            False,
            ["9 类场景预设", "8"],
        ),
        (
            "drift-store",
            lambda root: _append(
                os.path.join(root, "web", "store.js"), "\n// 自测漂移：22 项能力域——12 项生产级\n"
            ),
            False,
            ["web/store.js", "12 项生产级"],
        ),
        (
            "drift-agents-repos",
            lambda root: _append(
                os.path.join(root, "AGENTS.md"), "\n自测漂移：18–22 个插件仓库。\n"
            ),
            False,
            ["AGENTS.md", "18–22 个插件仓库", "24"],
        ),
        (
            "drift-detail-lang",
            lambda root: _append(
                os.path.join(root, "docs", "DETAIL.en.md"),
                "\n自测漂移：18–22 independent plugin repositories.\n",
            ),
            False,
            ["DETAIL.en.md", "18–22 independent plugin repositories", "24"],
        ),
        (
            "drift-resource-model",
            lambda root: _append(
                os.path.join(root, "docs", "RESOURCE-MODEL.md"),
                "\n自测漂移：22 个插件里大多数不应常驻。\n",
            ),
            False,
            ["RESOURCE-MODEL.md", "22 个插件里", "24"],
        ),
        (
            "drift-settings-product",
            lambda root: _append(
                os.path.join(root, "web", "settings.js"), "\n// 自测漂移：23 产品 + echo\n"
            ),
            False,
            ["web/settings.js", "23 产品", "20"],
        ),
        (
            "excluded-history",
            _write_history_drift,
            True,
            ["[INFO] 显式排除", "MILESTONE"],
        ),
        (
            "parse-fail",
            lambda root: os.remove(os.path.join(root, "docs", "FEATURE-PARITY.md")),
            False,
            ["FEATURE-PARITY", "真源解析失败"],
        ),
        (
            "missing-target",
            lambda root: os.remove(os.path.join(root, "web", "store.js")),
            True,
            ["[SKIP]", "store.js"],
        ),
    ]
    try:
        for name, mutate, want_zero, needles in cases:
            try:
                fixture = _make_fixture(real_root, os.path.join(tmp, name))
            except RuntimeError as exc:
                print("[FAIL] self-test %s: %s" % (name, exc))
                failed += 1
                continue
            if mutate is not None:
                mutate(fixture)
            code, output = _run_checker(fixture)
            good = (code == 0) if want_zero else (code != 0)
            missing = [needle for needle in needles if needle not in output]
            if good and not missing:
                print("[OK] self-test %s: exit=%d（期望 %s）" % (name, code, "0" if want_zero else "非 0"))
            else:
                failed += 1
                print(
                    "[FAIL] self-test %s: exit=%d（期望 %s）；未命中断言 %s"
                    % (name, code, "0" if want_zero else "非 0", missing or "无")
                )
                tail = output.splitlines()[-8:]
                for row in tail:
                    print("       " + row)
        if failed:
            print("[FAIL] self-test 未通过：%d 项失败" % failed)
            return 1
        print(
            "[OK] self-test 全部通过：干净副本 exit 0；漂移 / 真源缺失均非 0；"
            "目标缺失 SKIP 不阻断；历史文档（MILESTONE/PLAN/ADR）显式排除仍 exit 0"
        )
        return 0
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


# ---------------- CLI ----------------

def main(argv):
    root = None
    run_selftest = False
    i = 0
    while i < len(argv):
        arg = argv[i]
        if arg == "--self-test":
            run_selftest = True
        elif arg == "--root":
            i += 1
            if i >= len(argv):
                print("--root 需要一个目录参数", file=sys.stderr)
                return 2
            root = argv[i]
        elif arg in ("-h", "--help"):
            print(__doc__ or "bash scripts/copy-consistency-check.sh [--root DIR] [--self-test]")
            return 0
        else:
            print("未知参数：%s" % arg, file=sys.stderr)
            return 2
        i += 1
    if run_selftest:
        return selftest()
    return run_check(root or DEFAULT_ROOT)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
PY
