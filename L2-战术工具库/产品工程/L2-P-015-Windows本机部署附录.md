---
id: L2-P-015
title: Windows 本机部署环境附录
layer: L2
track: 产品工程
strength: 默认
tier_from: -
tags: [Windows, 部署]
dims: [运维]
status: 验证中
confirmed: 待确认
source: 采纳AI建议
origin: ME-OS 开发过程中 AI 排查出的环境问题
evidence: [ME-OS ERR-001, ME-OS ERR-002, ME-OS ERR-003, ME-OS ERR-009]
supersedes: []
superseded_by:
version: 1
updated: 2026-12-29
---

## 一句话

在 Windows 本机常驻运行的小服务，有一组和业务无关、但很容易踩的环境坑。

## 什么时候用 / 什么时候别用

- 用：在 Windows 电脑上本机常驻的服务或工具。
- 别用：部署在 Linux 服务器或容器里的项目（迁过去后这张卡大部分不适用）。

## 怎么做（要点）

- 后台常驻进程要用系统级方式创建（例如 WMI 创建进程），否则会随调用它的命令行窗口一起被回收。
- 本机自测访问 127.0.0.1 时要绕开系统代理（对应 N2）。
- VBS 脚本保持纯英文字符；VBS 的 And 不短路，条件判断要写成嵌套 If。
- Windows 自带的 PowerShell 5.1 不支持 `&&` 和 `变量=值 命令` 这种写法。
- 程序里调用 `.cmd` 包装的命令行工具，要经过 `cmd /c`。
- 停进程只按启动时记下的 PID（对应 N5）。
- 命令行访问 GitHub 时，要显式设置代理环境变量。

## 演变记录

- v1 2026-12-29：整理自 ME-OS 的 4 条错误记录。都是 AI 排查出来的，你确认有用后再改为「已确认」。
