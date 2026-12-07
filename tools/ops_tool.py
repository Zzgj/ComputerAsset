#!/usr/bin/env python3
# -*- coding: utf-8 -*-
r"""ComputerAsset 运维工具 v2.0

把「检测 / 修复 / 升级」三件事收在一个工具里，直连服务器共享目录即可完成，
不需要登录服务器，也不需要服务器装 Node。

三种能力：
  检测  — 读版本、迁移目录、数据库结构、服务状态，给结论
  修复  — 备份库 → 重放缺失迁移（补列+回填+写账目）→ 兜底补列 → 复查
  升级  — 停服检查 → 复制新包 → 提示跑 upgrade.bat

用法：
  图形界面：双击本文件或 exe
  命令行  ：python ops_tool.py --check --server "\\server\C$\...\deploy-package"
            python ops_tool.py --repair --server "..." --yes
            python ops_tool.py --upgrade --local "D:\...\deploy-package" --server "..."
"""

import argparse
import os
import queue
import sys
import threading
import time
import webbrowser

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ops_core as core

# tkinter 延迟导入：命令行模式（--check/--repair/--upgrade）不需要 GUI，
# 服务器上常见的精简 Python 往往没有 tkinter。若在模块顶部硬导入，
# 会导致连纯命令行体检都无法运行。
tk = None
ttk = filedialog = messagebox = scrolledtext = None


def _load_tk():
    """仅在真正需要构建 GUI 时导入 tkinter。"""
    global tk, ttk, filedialog, messagebox, scrolledtext
    if tk is not None:
        return
    try:
        import tkinter as _tk
        from tkinter import ttk as _ttk, filedialog as _fd
        from tkinter import messagebox as _mb, scrolledtext as _st
    except ImportError as e:
        raise SystemExit(
            "[错误] 当前 Python 缺少 tkinter，无法启动图形界面。\n"
            "       请改用命令行模式，例如：\n"
            "         ops_tool.exe --check --server \"\\\\server\\C$\\...\\deploy-package\"\n"
            f"       原始错误: {e}"
        )
    tk, ttk, filedialog = _tk, _ttk, _fd
    messagebox, scrolledtext = _mb, _st

# ─────────────────────────── 配色 ───────────────────────────

C_BG = "#f5f6f8"
C_CARD = "#ffffff"
C_TEXT = "#1f2328"
C_MUTED = "#656d76"
C_OK = "#1a7f37"
C_WARN = "#9a6700"
C_ERR = "#cf222e"
C_INFO = "#0969da"
C_ACCENT = "#0969da"
C_BORDER = "#d0d7de"
C_LOG_BG = "#1c1c1e"
C_LOG_FG = "#d4d4d4"


class OpsToolApp:
    def __init__(self, root):
        # 延迟导入的兜底：直接构造本类的调用方（测试脚本等）无需先手动加载
        _load_tk()
        self.root = root
        self.root.title(f"{core.APP_TITLE}  v{core.APP_VERSION}")
        self.root.geometry(core.WINDOW_SIZE)
        self.root.minsize(900, 640)
        self.root.configure(bg=C_BG)

        self.local_var = tk.StringVar(value=core.DEFAULT_LOCAL)
        self.server_var = tk.StringVar(value=core.DEFAULT_SERVER)
        self.busy = False
        self.msg_q = queue.Queue()
        self.report = None
        self._alive = True
        self._poll_id = None
        self.root.protocol("WM_DELETE_WINDOW", self._on_close)

        self._setup_style()
        self._build_ui()
        self._poll()

    def _on_close(self):
        """关闭窗口：停掉轮询定时器再销毁，避免后台线程回调已销毁控件。"""
        self._alive = False
        if self._poll_id is not None:
            try:
                self.root.after_cancel(self._poll_id)
            except tk.TclError:
                pass
        self.root.destroy()

    # ─────────────── 样式 ───────────────

    def _setup_style(self):
        st = ttk.Style()
        try:
            st.theme_use("clam")
        except tk.TclError:
            pass
        st.configure("TFrame", background=C_BG)
        st.configure("Card.TFrame", background=C_CARD, relief="flat")
        st.configure("TLabel", background=C_BG, foreground=C_TEXT,
                     font=("Microsoft YaHei", 9))
        st.configure("Card.TLabel", background=C_CARD, foreground=C_TEXT,
                     font=("Microsoft YaHei", 9))
        st.configure("Title.TLabel", background=C_BG, foreground=C_TEXT,
                     font=("Microsoft YaHei", 15, "bold"))
        st.configure("Sub.TLabel", background=C_BG, foreground=C_MUTED,
                     font=("Microsoft YaHei", 9))
        st.configure("Section.TLabel", background=C_CARD, foreground=C_TEXT,
                     font=("Microsoft YaHei", 10, "bold"))
        st.configure("TLabelframe", background=C_CARD, bordercolor=C_BORDER)
        st.configure("TLabelframe.Label", background=C_CARD, foreground=C_MUTED,
                     font=("Microsoft YaHei", 9, "bold"))
        st.configure("TButton", font=("Microsoft YaHei", 9))
        st.configure("Primary.TButton", font=("Microsoft YaHei", 10, "bold"))
        st.configure("TEntry", fieldbackground="#ffffff")
        st.configure("TNotebook", background=C_BG, borderwidth=0)
        st.configure("TNotebook.Tab", font=("Microsoft YaHei", 9),
                     padding=(16, 8))
        st.configure("Treeview", font=("Microsoft YaHei", 9), rowheight=24,
                     background=C_CARD, fieldbackground=C_CARD)
        st.configure("Treeview.Heading", font=("Microsoft YaHei", 9, "bold"))
        st.configure("Green.Horizontal.TProgressbar", background=C_OK)

    # ─────────────── UI ───────────────

    def _build_ui(self):
        outer = ttk.Frame(self.root)
        outer.pack(fill="both", expand=True, padx=14, pady=12)
        outer.columnconfigure(0, weight=1)
        outer.rowconfigure(4, weight=1)

        # 标题行
        head = ttk.Frame(outer)
        head.grid(row=0, column=0, sticky="ew", pady=(0, 10))
        head.columnconfigure(1, weight=1)
        ttk.Label(head, text="ComputerAsset 运维工具", style="Title.TLabel").grid(
            row=0, column=0, sticky="w")
        ttk.Label(head, text="检测 · 修复 · 升级，一个工具搞定",
                  style="Sub.TLabel").grid(row=1, column=0, sticky="w")
        self.badge = tk.Label(head, text="就绪", bg="#eaeef2", fg=C_MUTED,
                              font=("Microsoft YaHei", 9, "bold"), padx=14, pady=5)
        self.badge.grid(row=0, column=2, rowspan=2, sticky="e")

        # 路径卡片
        card = ttk.Frame(outer, style="Card.TFrame")
        card.grid(row=1, column=0, sticky="ew", pady=(0, 10))
        card.columnconfigure(1, weight=1)
        pad = {"padx": 14, "pady": 7}

        ttk.Label(card, text="本地升级包", style="Card.TLabel").grid(
            row=0, column=0, sticky="e", **pad)
        ttk.Entry(card, textvariable=self.local_var).grid(
            row=0, column=1, sticky="ew", pady=7)
        ttk.Button(card, text="浏览", width=7,
                   command=self._browse_local).grid(row=0, column=2, padx=(8, 14), pady=7)

        ttk.Label(card, text="服务器部署目录", style="Card.TLabel").grid(
            row=1, column=0, sticky="e", **pad)
        ttk.Entry(card, textvariable=self.server_var).grid(
            row=1, column=1, sticky="ew", pady=7)
        ttk.Button(card, text="浏览", width=7,
                   command=self._browse_server).grid(row=1, column=2, padx=(8, 14), pady=7)

        # 操作按钮行
        bar = ttk.Frame(outer)
        bar.grid(row=2, column=0, sticky="ew", pady=(0, 10))
        self.btn_check = ttk.Button(bar, text="① 检测", style="Primary.TButton",
                                    command=self._do_check)
        self.btn_check.pack(side="left", padx=(0, 8))
        self.btn_repair = ttk.Button(bar, text="② 修复数据库", style="Primary.TButton",
                                     command=self._do_repair)
        self.btn_repair.pack(side="left", padx=(0, 8))
        self.btn_upgrade = ttk.Button(bar, text="③ 升级", style="Primary.TButton",
                                      command=self._do_upgrade)
        self.btn_upgrade.pack(side="left", padx=(0, 8))
        ttk.Separator(bar, orient="vertical").pack(side="left", fill="y", padx=10)
        self.btn_stop = ttk.Button(bar, text="停止服务", command=self._do_stop_hint)
        self.btn_stop.pack(side="left", padx=(0, 8))
        self.btn_report = ttk.Button(bar, text="导出报告", command=self._export_report)
        self.btn_report.pack(side="left")

        # 进度条单独占一行，避免和按钮挤在一起
        prog_row = ttk.Frame(outer)
        prog_row.grid(row=3, column=0, sticky="ew", pady=(0, 10))
        prog_row.columnconfigure(0, weight=1)   # 进度条占满剩余宽度
        self.progress = ttk.Progressbar(prog_row, mode="determinate", maximum=100)
        self.progress.grid(row=0, column=0, sticky="ew", padx=(0, 12))
        self.prog_label = ttk.Label(prog_row, text="空闲", style="Sub.TLabel",
                                    width=6, anchor="e")
        self.prog_label.grid(row=0, column=1, sticky="e")

        # 主体：左结论 / 右日志
        body = ttk.Frame(outer)
        body.grid(row=4, column=0, sticky="nsew")
        body.columnconfigure(0, weight=5)
        body.columnconfigure(1, weight=4)
        body.rowconfigure(0, weight=1)

        # 左：结论
        left = ttk.LabelFrame(body, text=" 检测结论 ")
        left.grid(row=0, column=0, sticky="nsew", padx=(0, 8))
        left.columnconfigure(0, weight=1)
        left.rowconfigure(1, weight=1)

        sum_wrap = ttk.Frame(left)
        sum_wrap.grid(row=0, column=0, sticky="ew")
        sum_wrap.columnconfigure(0, weight=1)
        self.summary = tk.Text(sum_wrap, height=7, wrap="word", relief="flat",
                               bg=C_CARD, fg=C_TEXT, font=("Microsoft YaHei", 10),
                               padx=12, pady=10, state="disabled")
        self.summary.grid(row=0, column=0, sticky="ew")
        self.summary_scroll = ttk.Scrollbar(sum_wrap, orient="vertical",
                                            command=self.summary.yview)
        self.summary.configure(yscrollcommand=self.summary_scroll.set)
        for tag, color in (("ok", C_OK), ("warn", C_WARN),
                           ("error", C_ERR), ("info", C_INFO)):
            self.summary.tag_config(tag, foreground=color,
                                    font=("Microsoft YaHei", 10, "bold" if tag == "error" else "normal"))
        self.summary.tag_config("head", font=("Microsoft YaHei", 10, "bold"),
                                foreground=C_TEXT)

        cols = ("item", "value")
        self.tree = ttk.Treeview(left, columns=cols, show="headings", height=14)
        self.tree.heading("item", text="项目")
        self.tree.heading("value", text="值")
        self.tree.column("item", width=170, anchor="w")
        self.tree.column("value", width=320, anchor="w")
        self.tree.grid(row=1, column=0, sticky="nsew", padx=(10, 0), pady=(6, 10))
        tscroll = ttk.Scrollbar(left, orient="vertical", command=self.tree.yview)
        tscroll.grid(row=1, column=1, sticky="ns", pady=(6, 10))
        self.tree.configure(yscrollcommand=tscroll.set)
        self.tree.tag_configure("bad", foreground=C_ERR)
        self.tree.tag_configure("good", foreground=C_OK)
        self.tree.tag_configure("mid", foreground=C_WARN)

        # 右：日志
        right = ttk.LabelFrame(body, text=" 操作日志 ")
        right.grid(row=0, column=1, sticky="nsew")
        right.columnconfigure(0, weight=1)
        right.rowconfigure(0, weight=1)
        self.log = scrolledtext.ScrolledText(right, wrap="word", relief="flat",
                                             bg=C_LOG_BG, fg=C_LOG_FG,
                                             font=("Consolas", 9),
                                             insertbackground=C_LOG_FG,
                                             padx=10, pady=8, state="disabled")
        self.log.grid(row=0, column=0, sticky="nsew", padx=6, pady=6)
        self.log.tag_config("ok", foreground="#4ec9b0")
        self.log.tag_config("err", foreground="#f48771")
        self.log.tag_config("warn", foreground="#dcdcaa")
        self.log.tag_config("dim", foreground="#808080")

        # 底部状态
        foot = ttk.Frame(outer)
        foot.grid(row=5, column=0, sticky="ew", pady=(8, 0))
        foot.columnconfigure(0, weight=1)
        self.status = ttk.Label(foot, text="就绪 · 建议顺序：① 检测 → ② 修复（如需要）→ ③ 升级",
                                style="Sub.TLabel", padding=(2, 6),
                                font=("Microsoft YaHei", 9))
        self.status.grid(row=0, column=0, sticky="w")

    # ─────────────── 日志/状态 ───────────────

    def _log(self, msg, tag=None):
        self.msg_q.put(("log", (msg, tag)))

    def _flush_log(self, msg, tag=None):
        self.log.config(state="normal")
        self.log.insert("end", msg + "\n", tag or ())
        self.log.see("end")
        self.log.config(state="disabled")

    def _set_status(self, text):
        self.msg_q.put(("status", text))

    def _set_badge(self, text, color, bg):
        self.msg_q.put(("badge", (text, color, bg)))

    def _set_progress(self, v):
        self.msg_q.put(("progress", v))

    def _set_busy(self, busy):
        self.msg_q.put(("busy", busy))

    def _poll(self):
        # 窗口已销毁则停止轮询，避免 TclError: invalid command name "..._poll"
        if not self._alive:
            return
        try:
            while True:
                kind, data = self.msg_q.get_nowait()
                if kind == "log":
                    self._flush_log(*data)
                elif kind == "status":
                    self.status.config(text=data)
                elif kind == "badge":
                    text, color, bg = data
                    self.badge.config(text=text, fg=color, bg=bg)
                elif kind == "progress":
                    self.progress.config(value=data)
                    self.prog_label.config(text=f"{int(data)}%" if data else "空闲")
                elif kind == "busy":
                    self._apply_busy(data)
                elif kind == "report":
                    self._render_report(data)
                elif kind == "done":
                    title, body, is_err = data
                    if is_err:
                        messagebox.showerror(title, body)
                    else:
                        messagebox.showinfo(title, body)
        except queue.Empty:
            pass
        except tk.TclError:
            # 控件已随窗口销毁
            self._alive = False
            return
        if self._alive:
            self._poll_id = self.root.after(120, self._poll)

    def _apply_busy(self, busy):
        self.busy = busy
        state = "disabled" if busy else "normal"
        for b in (self.btn_check, self.btn_repair, self.btn_upgrade,
                  self.btn_stop, self.btn_report):
            b.config(state=state)

    # ─────────────── 路径 ───────────────

    def _browse_local(self):
        d = filedialog.askdirectory(title="选择本地 deploy-package 目录",
                                    initialdir=self.local_var.get() or "D:\\")
        if d:
            self.local_var.set(os.path.normpath(d))

    def _browse_server(self):
        d = filedialog.askdirectory(title="选择服务器 deploy-package 目录（可填 UNC 路径）",
                                    initialdir=self.server_var.get() or "C:\\")
        if d:
            self.server_var.set(os.path.normpath(d))

    def _paths(self):
        local = core.norm(self.local_var.get())
        server = core.norm(self.server_var.get())
        if not server:
            messagebox.showwarning("缺少参数", "请填写服务器部署目录")
            return None, None
        return local, server

    # ─────────────── ① 检测 ───────────────

    def _do_check(self):
        local, server = self._paths()
        if server is None:
            return
        if self.busy:
            return
        self._set_busy(True)
        self._set_badge("检测中…", C_INFO, "#ddf4ff")
        self._set_status("正在检测服务器状态…")
        self._set_progress(15)
        self._log("=" * 56, "dim")
        self._log(f"开始检测  {time.strftime('%H:%M:%S')}", "dim")
        self._log(f"服务器: {server}", "dim")
        if local:
            self._log(f"本地包: {local}", "dim")

        def worker():
            try:
                ok, msg = core.test_network_reachable(server)
                self._log(f"网络: {'OK' if ok else '失败'} — {msg}",
                          "ok" if ok else "err")
                if not ok:
                    self._set_badge("网络不通", C_ERR, "#ffebe9")
                    self._set_status("网络不通")
                    self.msg_q.put(("done", ("检测失败", msg, True)))
                    return

                acc, amsg = core.test_path_accessible(server)
                self._log(f"路径: {'OK' if acc else '失败'} — {amsg}",
                          "ok" if acc else "err")
                if not acc:
                    self._set_badge("路径不可访问", C_ERR, "#ffebe9")
                    self._set_status("路径不可访问")
                    self.msg_q.put(("done", ("检测失败", amsg, True)))
                    return

                self._set_progress(50)
                report = core.inspect_server(server, local)
                self.msg_q.put(("report", report))
                self._set_progress(100)

                lines = core.summarize_report(report)
                has_err = any(lv == "error" for lv, _ in lines)
                has_warn = any(lv == "warn" for lv, _ in lines)
                if has_err:
                    self._set_badge("需要处理", C_ERR, "#ffebe9")
                    self._set_status("检测完成：发现问题，建议执行 ② 修复数据库")
                elif has_warn:
                    self._set_badge("有提醒", C_WARN, "#fff8c5")
                    self._set_status("检测完成：有提醒项")
                else:
                    self._set_badge("一切正常", C_OK, "#dafbe1")
                    self._set_status("检测完成：服务器状态正常")
            except Exception as e:
                self._log(f"[异常] {e}", "err")
                self._set_badge("检测异常", C_ERR, "#ffebe9")
                self.msg_q.put(("done", ("检测异常", str(e), True)))
            finally:
                self._set_busy(False)

        threading.Thread(target=worker, daemon=True).start()

    def _render_report(self, r):
        self.report = r
        # 结论区
        self.summary.config(state="normal")
        self.summary.delete("1.0", "end")
        for level, text in core.summarize_report(r):
            prefix = {"ok": "✓ ", "warn": "! ", "error": "✗ ", "info": "· "}[level]
            self.summary.insert("end", prefix + text + "\n", level)
        self.summary.config(state="disabled")
        # 按实际行数自适应高度：内容少不留白，内容多不截断（超过 10 行显示滚动条）
        n_lines = int(self.summary.index("end-1c").split(".")[0])
        show_scroll = n_lines > 10
        self.summary.configure(height=max(3, min(n_lines, 10)))
        if show_scroll:
            self.summary_scroll.grid(row=0, column=1, sticky="ns")
        else:
            self.summary_scroll.grid_remove()

        # 明细表
        self.tree.delete(*self.tree.get_children())
        rows = []

        def add(item, value, tag=None):
            rows.append((item, value, tag))

        add("服务器路径", r["server_root"], None if r["exists"] else "bad")
        add("版本（服务器）", r["version"] or f"读取失败: {r['version_error']}",
            "good" if r["version"] else "bad")
        if r.get("local_version"):
            same = r["local_version"] == r["version"]
            add("版本（本地）", r["local_version"], "good" if same else "mid")
        if r["service_running"] is True:
            add("服务状态", f"运行中（端口 {r['service_port']}）", "mid")
        elif r["service_running"] is False:
            add("服务状态", f"已停止（端口 {r['service_port']}）", "good")
        else:
            add("服务状态", "无法探测", None)
        add("数据库文件", r["database_path"] or "未定位",
            "good" if r["database_path"] else "bad")
        if r["database_size"]:
            add("数据库大小", f"{r['database_size'] / 1024 / 1024:.1f} MB")
        add("integrity_check", r["integrity"] or "未检查",
            "good" if r["integrity"] == "ok" else "bad")
        add("表数量", str(r["tables"]))
        add("迁移（磁盘）", str(r["migrations_on_disk"]))
        add("迁移（已应用）", str(r["migrations_applied"]),
            "good" if not r["pending_migrations"] else "bad")
        if r["pending_migrations"]:
            add("待执行迁移", ", ".join(r["pending_migrations"]), "bad")
        add("缺表", str(len(r["missing_tables"])) if r["missing_tables"] else "无",
            "bad" if r["missing_tables"] else "good")
        add("缺列", str(len(r["missing_columns"])) if r["missing_columns"] else "无",
            "bad" if r["missing_columns"] else "good")
        for c in r["missing_columns"]:
            add(f"  └ {c['table']}.{c['column']}",
                f"{c['prisma_type']} → {c['sql_type']} "
                f"[{'可自动补' if c['repairable'] else '需人工'}]",
                "mid" if c["repairable"] else "bad")
        add("自检 CLI", "有" if r["has_schema_cli"] else "无（旧包，本工具不依赖）",
            "good" if r["has_schema_cli"] else "mid")
        add("prisma CLI", "有" if r["has_prisma_cli"] else "无",
            "good" if r["has_prisma_cli"] else "bad")
        for k, v in (r.get("counts") or {}).items():
            add(f"记录数 {k}", str(v))
        add("检测时间", r["checked_at"])

        # 项目列统一深色，避免颜色噪声；状态色只体现在值列
        self.tree.tag_configure("v_bad", foreground=C_TEXT)
        for item, value, tag in rows:
            self.tree.insert("", "end", values=(item, value),
                             tags=(tag,) if tag else ())

        self._log(f"检测完成：缺列 {len(r['missing_columns'])} 个，"
                  f"待执行迁移 {len(r['pending_migrations'])} 个，"
                  f"integrity={r['integrity']}",
                  "ok" if not r["missing_columns"] and not r["pending_migrations"] else "warn")

    # ─────────────── ② 修复 ───────────────

    def _do_repair(self):
        local, server = self._paths()
        if server is None or self.busy:
            return

        ok, msg = core.test_path_accessible(server)
        if not ok:
            messagebox.showerror("路径不可访问", msg)
            return

        # 先做一次只读检测，把要修的东西列给用户确认
        self._set_status("正在分析需要修复的内容…")
        report = core.inspect_server(server, local)
        self.msg_q.put(("report", report))

        if not report["missing_tables"] and not report["missing_columns"] \
                and not report["pending_migrations"]:
            messagebox.showinfo("无需修复",
                                "数据库结构与 schema.prisma 一致，没有待执行的迁移。\n\n"
                                "如果页面仍有问题，请检查服务日志或前端缓存。")
            return

        items = []
        if report["pending_migrations"]:
            items.append(f"· 待执行迁移 {len(report['pending_migrations'])} 个：\n    " +
                         "\n    ".join(report["pending_migrations"]))
        if report["missing_columns"]:
            cols = [f"{c['table']}.{c['column']}" for c in report["missing_columns"]]
            items.append(f"· 缺失列 {len(cols)} 个：\n    " + "\n    ".join(cols))
        if report["missing_tables"]:
            items.append(f"· 缺失整表 {len(report['missing_tables'])} 个（需人工处理）：\n    " +
                         "\n    ".join(report["missing_tables"]))

        warn = ""
        if report["service_running"]:
            warn = (f"\n\n⚠ 服务正在运行（端口 {report['service_port']}）。\n"
                    "  修复会写数据库，建议先停服务，否则可能遇到数据库锁定。")

        if not messagebox.askyesno(
                "确认修复",
                f"将修复数据库：\n\n{report['database_path']}\n\n" +
                "\n\n".join(items) + warn +
                "\n\n修复前会自动备份数据库。继续？"):
            return

        self._set_busy(True)
        self._set_badge("修复中…", C_INFO, "#ddf4ff")
        self._set_progress(0)
        self._log("=" * 56, "dim")
        self._log(f"开始修复  {time.strftime('%H:%M:%S')}", "dim")

        def log_fn(m):
            tag = None
            if "[OK]" in m or "[备份]" in m or "[完成]" in m:
                tag = "ok"
            elif "[失败]" in m or "[错误]" in m:
                tag = "err"
            elif "[警告]" in m or "[WARN]" in m:
                tag = "warn"
            self._log(m, tag)

        def worker():
            try:
                self._set_progress(20)
                res = core.repair_server(server, log=log_fn, do_backup=True)
                self._set_progress(90)

                # 复查
                after = core.inspect_server(server, local)
                self.msg_q.put(("report", after))
                self._set_progress(100)

                if res["ok"]:
                    self._set_badge("修复成功", C_OK, "#dafbe1")
                    self._set_status("修复完成，数据库结构已一致。可以启动服务并 Ctrl+F5 刷新页面。")
                    self.msg_q.put(("done", (
                        "修复成功",
                        "数据库结构已与 schema.prisma 一致。\n\n"
                        "下一步：\n"
                        "  1. 启动服务（服务器上执行 deploy.bat 或 restart.bat）\n"
                        "  2. 浏览器 Ctrl+F5 强制刷新\n"
                        "  3. 确认仪表盘有数据", False)))
                else:
                    self._set_badge("修复未完成", C_WARN, "#fff8c5")
                    detail = res.get("error") or (
                        "剩余差异：\n"
                        f"  缺表: {res.get('remaining_missing_tables')}\n"
                        f"  缺列: {res.get('remaining_missing_columns')}\n"
                        f"  待执行迁移: {res.get('remaining_pending')}")
                    self._set_status("修复未完全成功，请查看日志")
                    self.msg_q.put(("done", ("修复未完成", detail, True)))
            except Exception as e:
                self._log(f"[异常] {e}", "err")
                self._set_badge("修复异常", C_ERR, "#ffebe9")
                self.msg_q.put(("done", ("修复异常", str(e), True)))
            finally:
                self._set_busy(False)

        threading.Thread(target=worker, daemon=True).start()

    # ─────────────── ③ 升级 ───────────────

    def _do_upgrade(self):
        local, server = self._paths()
        if server is None or self.busy:
            return
        if not local:
            messagebox.showwarning("缺少参数", "升级需要本地升级包路径")
            return
        lv, lerr = core.read_version(local)
        if not lv:
            messagebox.showerror("本地包无效", f"无法读取本地版本：{lerr}")
            return
        sv, _ = core.read_version(server)

        if not messagebox.askyesno(
                "确认升级",
                f"将把本地升级包复制到服务器：\n\n"
                f"本地:   {local}\n"
                f"  版本: {lv}\n\n"
                f"服务器: {server}\n"
                f"  版本: {sv or '未知'}\n\n"
                f"将覆盖代码与迁移目录，保留 backend\\data 与 backend\\.env。\n"
                f"复制 node_modules 可能需要数分钟。继续？"):
            return

        self._set_busy(True)
        self._set_badge("升级中…", C_INFO, "#ddf4ff")
        self._set_progress(0)
        self._log("=" * 56, "dim")
        self._log(f"开始升级  {time.strftime('%H:%M:%S')}", "dim")
        self._log(f"  本地:   {local} (v{lv})", "dim")
        self._log(f"  服务器: {server} (v{sv or '未知'})", "dim")

        def log_fn(m):
            tag = None
            if "[完成]" in m or "[已复制]" in m or "[OK]" in m:
                tag = "ok"
            elif "[失败]" in m or "[错误]" in m:
                tag = "err"
            elif "[跳过]" in m or "[保护]" in m:
                tag = "dim"
            self._log(m, tag)

        def worker():
            try:
                res = core.run_upgrade(local, server, log=log_fn,
                                       progress=self._set_progress)
                if not res["ok"]:
                    self._set_badge("升级中止", C_ERR, "#ffebe9")
                    self._set_status("升级中止，请查看日志")
                    self.msg_q.put(("done", ("升级中止", res["error"], True)))
                    return

                # 复制完成后自动体检一次
                log_fn("")
                log_fn("文件复制完成，自动执行结构检测 ...")
                after = core.inspect_server(server, local)
                self.msg_q.put(("report", after))
                self._set_progress(100)

                has_issue = bool(after["pending_migrations"] or after["missing_columns"]
                                 or after["missing_tables"])
                if has_issue:
                    self._set_badge("需执行迁移", C_WARN, "#fff8c5")
                    self._set_status("文件已复制，但数据库还需更新")
                    self.msg_q.put(("done", (
                        "文件复制完成",
                        "文件已复制到服务器，但检测到数据库结构仍需更新。\n\n"
                        "请选择其一：\n"
                        "  A. 在服务器执行 upgrade.bat（推荐，会跑迁移并重启服务）\n"
                        "  B. 点本工具「② 修复数据库」直接修复\n\n"
                        f"待执行迁移: {after['pending_migrations'] or '无'}\n"
                        f"缺失列: {[c['column'] for c in after['missing_columns']] or '无'}",
                        False)))
                else:
                    self._set_badge("升级完成", C_OK, "#dafbe1")
                    self._set_status("升级完成，数据库结构正常")
                    self.msg_q.put(("done", (
                        "升级完成",
                        "文件复制完成，数据库结构检测正常。\n\n"
                        "下一步在服务器执行：\n"
                        f"  cd /d \"{server}\"\n"
                        "  upgrade.bat\n\n"
                        "或直接 deploy.bat 启动服务，然后浏览器 Ctrl+F5。", False)))
            except Exception as e:
                self._log(f"[异常] {e}", "err")
                self._set_badge("升级异常", C_ERR, "#ffebe9")
                self.msg_q.put(("done", ("升级异常", str(e), True)))
            finally:
                self._set_busy(False)

        threading.Thread(target=worker, daemon=True).start()

    # ─────────────── 其他 ───────────────

    def _do_stop_hint(self):
        server = core.norm(self.server_var.get())
        if not server:
            messagebox.showwarning("缺少参数", "请填写服务器部署目录")
            return
        stopped, msg = core.check_service_stopped(server)
        color = {"stopped": C_OK}.get("stopped", C_MUTED)
        self._log(f"[服务检查] {msg}", "ok" if stopped else "warn")
        if stopped is False:
            messagebox.showwarning(
                "服务正在运行",
                f"{msg}\n\n"
                f"请在服务器上执行：\n"
                f"  cd /d \"{server}\"\n"
                f"  stop.bat\n\n"
                f"停服后再执行修复或升级。")
        else:
            messagebox.showinfo("服务状态", msg)

    def _export_report(self):
        if not self.report:
            messagebox.showinfo("暂无数据", "请先执行一次「① 检测」")
            return
        path = filedialog.asksaveasfilename(
            title="导出检测报告",
            defaultextension=".txt",
            initialfile=f"ComputerAsset体检报告_{time.strftime('%Y%m%d_%H%M%S')}.txt",
            filetypes=[("文本文件", "*.txt"), ("所有文件", "*.*")])
        if not path:
            return
        r = self.report
        lines = [f"ComputerAsset 体检报告",
                 f"生成时间: {time.strftime('%Y-%m-%d %H:%M:%S')}",
                 f"工具版本: {core.APP_VERSION}",
                 "=" * 56, ""]
        for level, text in core.summarize_report(r):
            mark = {"ok": "[OK]", "warn": "[提醒]", "error": "[错误]", "info": "[信息]"}[level]
            lines.append(f"{mark} {text}")
        lines += ["", "=" * 56, "明细", "=" * 56]
        for item, value in [(r["server_root"], ""), ]:
            pass
        detail = [
            ("服务器路径", r["server_root"]),
            ("服务器版本", r["version"] or r["version_error"]),
            ("本地版本", r.get("local_version")),
            ("服务端口", r["service_port"]),
            ("服务运行", r["service_running"]),
            ("数据库文件", r["database_path"]),
            ("DATABASE_URL", r["database_url"]),
            ("数据库错误", r["database_error"]),
            ("数据库大小", r["database_size"]),
            ("integrity_check", r["integrity"]),
            ("表数量", r["tables"]),
            ("迁移目录数", r["migrations_on_disk"]),
            ("已应用迁移", r["migrations_applied"]),
            ("待执行迁移", r["pending_migrations"]),
            ("缺表", r["missing_tables"]),
            ("缺列", [f"{c['table']}.{c['column']} ({c['prisma_type']}→{c['sql_type']})"
                      for c in r["missing_columns"]]),
            ("有自检CLI", r["has_schema_cli"]),
            ("有prismaCLI", r["has_prisma_cli"]),
            ("记录数", r.get("counts")),
            ("检测时间", r["checked_at"]),
        ]
        for k, v in detail:
            lines.append(f"  {k}: {v}")
        try:
            with open(path, "w", encoding="utf-8") as f:
                f.write("\n".join(lines))
            messagebox.showinfo("导出成功", f"报告已保存：\n{path}")
        except OSError as e:
            messagebox.showerror("导出失败", str(e))


# ─────────────────────────── CLI ───────────────────────────


def _health_code(report):
    """把体检结果映射为退出码：0=健康，2=有问题或无法确认。

    注意：路径不存在、数据库无法定位/读取时，missing_* 都是空列表，
    不能只看这些字段，否则会把「检查失败」误报成「一切正常」。
    """
    if not report.get("exists"):
        return 2
    if report.get("database_error"):
        return 2
    if report.get("pending_migrations"):
        return 2
    if report.get("missing_tables") or report.get("missing_columns"):
        return 2
    if report.get("integrity") not in (None, "ok"):
        return 2
    return 0


def cli_main(argv):
    ap = argparse.ArgumentParser(description="ComputerAsset 运维工具（命令行模式）")
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--check", action="store_true", help="只检测")
    g.add_argument("--repair", action="store_true", help="检测并修复数据库")
    g.add_argument("--upgrade", action="store_true", help="升级文件复制")
    ap.add_argument("--local", default=core.DEFAULT_LOCAL, help="本地 deploy-package")
    ap.add_argument("--server", default=core.DEFAULT_SERVER, help="服务器 deploy-package")
    ap.add_argument("--yes", action="store_true", help="跳过确认")
    ap.add_argument("--json", action="store_true", help="以 JSON 输出检测结果")
    args = ap.parse_args(argv)

    server = core.norm(args.server)
    local = core.norm(args.local)

    if args.check:
        r = core.inspect_server(server, local)
        if args.json:
            print(json_dumps(r))
            return _health_code(r)
        print(f"ComputerAsset 体检  {r['checked_at']}")
        print(f"  服务器: {server}")
        print("-" * 56)
        for level, text in core.summarize_report(r):
            mark = {"ok": "[OK]  ", "warn": "[提醒]", "error": "[错误]", "info": "[信息]"}[level]
            print(f"{mark} {text}")
        return _health_code(r)

    if args.repair:
        if not args.yes:
            ans = input(f"将修复 {server} 的数据库（会自动备份）。继续? [y/N] ")
            if ans.strip().lower() != "y":
                print("已取消")
                return 1
        res = core.repair_server(server, log=lambda m: print(m), do_backup=True)
        return 0 if res["ok"] else 3

    if args.upgrade:
        if not args.yes:
            ans = input(f"将把 {local} 复制到 {server}。继续? [y/N] ")
            if ans.strip().lower() != "y":
                print("已取消")
                return 1
        res = core.run_upgrade(local, server, log=lambda m: print(m))
        return 0 if res["ok"] else 3
    return 0


def json_dumps(obj):
    import json
    return json.dumps(obj, ensure_ascii=False, indent=2, default=str)


# ─────────────────────────── 入口 ───────────────────────────


def main():
    if len(sys.argv) > 1:
        sys.exit(cli_main(sys.argv[1:]))
    _load_tk()   # 只有 GUI 模式才需要 tkinter
    root = tk.Tk()
    OpsToolApp(root)
    root.mainloop()


if __name__ == "__main__":
    main()
