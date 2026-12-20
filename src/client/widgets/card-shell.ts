/**
 * 设置卡与列表面板共用的卡片外壳：宽度、内距与底色同源，只有内容节奏（`gap`）各自给。
 * 住在 `widgets` 这一层而不是某个功能目录：两个功能模块（会话回收站设置、插件列表整理）都要用，
 * 谁先发明它就归谁会让另一个模块向上倒挂。
 */
import type { CSSProperties } from 'react'
import { CARD } from './trash-view.js'

export const settingsCardShell = (gap: number): CSSProperties => ({
  ...CARD,
  flexDirection: 'column',
  alignItems: 'stretch',
  gap,
  width: '100%',
  boxSizing: 'border-box',
  padding: '14px 16px',
})
