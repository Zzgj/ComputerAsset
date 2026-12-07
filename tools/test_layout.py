# -*- coding: utf-8 -*-
"""GUI 布局自动校验：检测控件重叠、越界、被遮挡。

之前手工看截图 + 量单个控件尺寸，都没发现「按钮行和进度条同在 grid row=2」，
因为两者各自尺寸都正常，只是坐标重叠。这个脚本做几何两两求交，
把这类问题变成可自动断言的检查。
"""
import os
import sys
import time
import tkinter as tk

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ops_tool

PASS, FAIL = [], []


def check(name, cond, detail=""):
    (PASS if cond else FAIL).append(name)
    print(f"  [{'PASS' if cond else 'FAIL'}] {name}  {'' if cond else detail}")


def rect(w):
    """控件的窗口绝对矩形 (x1, y1, x2, y2)。"""
    return (w.winfo_rootx(), w.winfo_rooty(),
            w.winfo_rootx() + w.winfo_width(),
            w.winfo_rooty() + w.winfo_height())


def overlap_area(a, b):
    dx = min(a[2], b[2]) - max(a[0], b[0])
    dy = min(a[3], b[3]) - max(a[1], b[1])
    if dx <= 0 or dy <= 0:
        return 0
    return dx * dy


def collect(widget, out, depth=0):
    """递归收集所有可见的叶子控件（含按钮、标签、进度条等）。"""
    for child in widget.winfo_children():
        if not child.winfo_ismapped():
            continue
        if child.winfo_width() <= 1 or child.winfo_height() <= 1:
            continue
        kids = [c for c in child.winfo_children() if c.winfo_ismapped()]
        if not kids:
            out.append(child)
        else:
            out.append(child)
            collect(child, out, depth + 1)


def run_case(size):
    print()
    print(f"=== 窗口 {size} ===")
    root = tk.Tk()
    app = ops_tool.OpsToolApp(root)
    root.geometry(size)
    root.update()
    time.sleep(0.35)
    root.update()

    # 关键控件必须在册且可见
    named = {
        "btn_check": app.btn_check,
        "btn_repair": app.btn_repair,
        "btn_upgrade": app.btn_upgrade,
        "btn_stop": app.btn_stop,
        "btn_report": app.btn_report,
        "progress": app.progress,
        "prog_label": app.prog_label,
        "badge": app.badge,
        "summary": app.summary,
        "tree": app.tree,
        "log": app.log,
    }

    # 1. 全部可见
    hidden = [n for n, w in named.items() if not w.winfo_ismapped()]
    check(f"{size} 关键控件全部可见", not hidden, f"不可见: {hidden}")

    # 2. 按钮与进度条不重叠（本次 bug 的直接断言）
    btns = [app.btn_check, app.btn_repair, app.btn_upgrade,
            app.btn_stop, app.btn_report]
    bad = []
    for i, b in enumerate(btns):
        a = overlap_area(rect(b), rect(app.progress))
        if a > 0:
            bad.append((b.cget("text"), a))
        a2 = overlap_area(rect(b), rect(app.prog_label))
        if a2 > 0:
            bad.append((b.cget("text") + "/label", a2))
    check(f"{size} 按钮行与进度条无重叠", not bad, f"重叠: {bad}")

    # 3. 按钮之间不重叠
    bad = []
    for i in range(len(btns)):
        for j in range(i + 1, len(btns)):
            a = overlap_area(rect(btns[i]), rect(btns[j]))
            if a > 0:
                bad.append((btns[i].cget("text"), btns[j].cget("text"), a))
    check(f"{size} 按钮之间无重叠", not bad, f"重叠: {bad}")

    # 4. 所有叶子控件两两不重叠（排除父子关系）
    leaves = []
    collect(root, leaves)
    seen = set()
    uniq = []
    for w in leaves:
        key = (str(w), w.winfo_rootx(), w.winfo_rooty())
        if key in seen:
            continue
        seen.add(key)
        uniq.append(w)

    conflicts = []
    for i in range(len(uniq)):
        for j in range(i + 1, len(uniq)):
            a, b = uniq[i], uniq[j]
            # 跳过祖先/后代关系
            pa, pb = str(a), str(b)
            if pa.startswith(pb) or pb.startswith(pa):
                continue
            # 跳过容器类控件（Frame/Labelframe/Notebook 会自然包含子控件）
            if a.winfo_class() in ("TFrame", "TLabelframe", "Frame", "Labelframe",
                                   "TNotebook", "TScrollbar", "Scrollbar",
                                   "TEntry", "Entry", "TCombobox"):
                continue
            if b.winfo_class() in ("TFrame", "TLabelframe", "Frame", "Labelframe",
                                   "TNotebook", "TScrollbar", "Scrollbar",
                                   "TEntry", "Entry", "TCombobox"):
                continue
            area = overlap_area(rect(a), rect(b))
            if area > 4:  # 容忍 2px 抗锯齿/边框
                conflicts.append((a.winfo_class(), getattr(a, 'cget', lambda x: '')("text")
                                  if a.winfo_class() in ("TButton", "TLabel", "Label") else "",
                                  b.winfo_class(), area))
    check(f"{size} 叶子控件无意外重叠", not conflicts, f"{conflicts[:5]}")

    # 5. 不越出窗口
    rx2 = root.winfo_rootx() + root.winfo_width()
    ry2 = root.winfo_rooty() + root.winfo_height()
    outside = []
    for n, w in named.items():
        r = rect(w)
        if r[2] > rx2 + 1 or r[3] > ry2 + 1 or r[0] < root.winfo_rootx() - 1:
            outside.append((n, r))
    check(f"{size} 关键控件不越出窗口", not outside, f"{outside}")

    # 6. 按钮文字完整可见（宽度够）
    import tkinter.font as tkfont
    f = tkfont.Font(family="Microsoft YaHei", size=9)
    clipped = []
    for b in btns:
        txt = b.cget("text")
        need = f.measure(txt) + 20
        if b.winfo_width() < need:
            clipped.append((txt, b.winfo_width(), need))
    check(f"{size} 按钮文字未被裁切", not clipped, f"{clipped}")

    # 7. 进度条占满可用宽度（>60% 窗口）
    ratio = app.progress.winfo_width() / root.winfo_width()
    check(f"{size} 进度条宽度合理（>{0.6:.0%}）", ratio > 0.6, f"{ratio:.0%}")

    app._on_close()
    time.sleep(0.1)


def main():
    print("=" * 60)
    print("GUI 布局自动校验")
    print("=" * 60)
    for size in ("900x640", "1080x780", "1400x900", "1920x1080"):
        run_case(size)

    print()
    print("=" * 60)
    print(f"结果: {len(PASS)} passed, {len(FAIL)} failed")
    if FAIL:
        for f in FAIL:
            print("  FAILED:", f)
        sys.exit(1)
    print("=" * 60)


if __name__ == "__main__":
    main()
