# 界面改版与回滚

## 2026-12-09 界面改版

改版方向为「日本考试资料室」：首页采用按年份排列的试卷目录；做题页突出材料与作答区；成绩、错题、收藏和历史使用统一的复习目录。保留原有纯静态 HTML / CSS / ES Modules 架构、题库、评分算法和浏览器本地存储格式。

附带修正：模考统计排除练习记录，收藏入口打开正确标签，作文模考提交前不显示范文，搜索与答题卡键盘焦点处理，以及异步加载期间的路由竞争。

## 原版备份

- 备份分支：`backup/ui-before-2026-12-09`
- 原版提交：`cbdd42bc6020597a025ec0de232e94c8e239c065`
- 实施分支：`ui/exam-archive-2026-12-09`
- 主分支的最终改版提交标题：`Redesign EJU exam archive and study workspace`

备份分支只用于保留原版；无需删除或重建题库。

## 回滚方法

最终改版在 `main` 中保留为一次独立提交。推荐使用 `git revert`，让撤销操作也保留在历史中：

```bash
git switch main
git pull --ff-only origin main
git log --oneline --grep="Redesign EJU exam archive and study workspace"
git revert <上一步查到的改版提交SHA>
git push origin main
```

替换尖括号中的内容后执行。GitHub Pages 完成部署后，网站恢复旧界面。若后续又有修改，遇到冲突应先检查差异；不使用强制推送覆盖其他提交。

回滚界面代码不会清空浏览器中的作答记录。此次也没有更改 `eju_mock_v1_` 存储前缀或数据结构；需要跨设备留存记录时，仍可使用「复习档案 → 数据备份」导出 JSON。

## 验证范围

- 所有 JavaScript 文件语法检查与 Git 差异检查。
- 浏览器检查首页、阅读、作文、数学、结果与复习入口；390 / 768 / 1440 像素布局。
- 检查实际存档恢复、交卷、筛选、收藏、搜索与键盘弹层操作。
- 语音朗读仍依赖浏览器提供的日语音色，不是官方录音。

`ui-preview.html` 仅在实施分支用于响应式检查，不属于正式发布内容。
