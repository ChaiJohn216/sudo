# #Sudo 品牌与视觉规范（Brand Guidelines）

> **品牌名**：`#Sudo`
> **核心 Slogan**：做自己话语权的管理员
> **品牌隐喻**：Unix/Linux 终端中，`$` 代表受限的普通用户，而 **`#`** 是获得 `root` 最高权限后的超级管理员提示符；`sudo` 则是主动提权、掌控系统与表达主权的动作。

---

## 1. 品牌定位与视觉方向

`#Sudo` 是一个基于公开 GitHub 哈希链账本与 Liquid Glass 移动端体验的极客 Markdown 文章社区。文章像代码仓库一样可 Fork、可修订、可下载、可开 Issue 与讨论；读者可以在正文中对任意单句划下**赞同（翠绿荧光笔）**或**反对（绯红荧光笔）**批注。

视觉语言遵循三大原则：
1. **终端主权感（Unix Terminal DNA）**：以等宽字体、深邃终端玻璃面板、root `#` 符号与块状光标 `▍` 传达纯粹的程序员与技术社区气质。
2. **核心交互同构（Highlighter Semantics）**：图标本身直接编码产品的标志性交互——上绿（赞同 agree）与下红（反对 argue）双色荧光笔笔触，构成 `#` 的两条横划。
3. **液态玻璃通透性（Liquid Glass Harmony）**：深色终端玻璃容器带有克制的顶部高光折射与细边描边，无论叠加在亮色极光背景还是暗色玻璃导航栏上均保持高对比度与零违和感。

---

## 2. 三个程序员主题 SVG Logo 创意方案对比

### 方案一（最终选定）：Root Highlight · 提权荧光笔 `#▍`

- **核心意象**：圆角方形深色终端玻璃图标内，以倾斜的粗体 root 提示符 `#` 为视觉中心；两条横划画成带斜切笔尖与高光条纹的**荧光笔笔触**——上方翠绿渐变代表「赞同（Agree）」，下方绯红渐变代表「反对（Argue）」；右侧紧跟一枚缓慢闪烁的终端块状光标 `▍`，象征“此刻轮到你落笔表态”。
- **字标与 Slogan**：等宽粗体 `#Sudo`（`#` 施以翠绿→绯红纵向渐变，直接呼应图标上绿下红双轨荧光笔），下方辅以克制、清晰的小字 Slogan「做自己话语权的管理员」。
- **选定理由**：
  - 符号极简，仅由 `#` + `▍` 两个高辨识度原子图形构成，在 16×16 浏览器标签页 favicon、30×30 移动端顶栏、512×512 PWA Maskable 主屏图标下都清晰锐利；
  - 将「root 话语权（`#`）」与「逐句荧光笔共识（上绿下红）」完美融为单一视觉图腾，看一眼就能记住产品差异化；
  - 主体图形严格居中收敛于 80% 安全圆（`r ≤ 204.8 / 512`）之内，完美适配 Android/iOS PWA Maskable 裁切。

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256" role="img" aria-label="方案一：Root Highlight 提权荧光笔">
  <defs>
    <clipPath id="c1-clip"><rect width="256" height="256" rx="58" /></clipPath>
    <linearGradient id="c1-bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#111b33" />
      <stop offset="50%" stop-color="#090e1c" />
      <stop offset="100%" stop-color="#040710" />
    </linearGradient>
    <radialGradient id="c1-ga" cx="38%" cy="39%" r="38%">
      <stop offset="0%" stop-color="#10b981" stop-opacity="0.30" />
      <stop offset="100%" stop-color="#10b981" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="c1-gr" cx="42%" cy="63%" r="36%">
      <stop offset="0%" stop-color="#f43f5e" stop-opacity="0.26" />
      <stop offset="100%" stop-color="#f43f5e" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="c1-rim" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.50" />
      <stop offset="45%" stop-color="#94a3b8" stop-opacity="0.16" />
      <stop offset="100%" stop-color="#7dd3fc" stop-opacity="0.30" />
    </linearGradient>
    <linearGradient id="c1-stem" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#ffffff" />
      <stop offset="100%" stop-color="#cbd5e1" />
    </linearGradient>
    <linearGradient id="c1-agree" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#6ee7b7" />
      <stop offset="55%" stop-color="#10b981" />
      <stop offset="100%" stop-color="#059669" />
    </linearGradient>
    <linearGradient id="c1-argue" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#fda4af" />
      <stop offset="55%" stop-color="#f43f5e" />
      <stop offset="100%" stop-color="#e11d48" />
    </linearGradient>
    <linearGradient id="c1-cur" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#f8fafc" />
      <stop offset="55%" stop-color="#bae6fd" />
      <stop offset="100%" stop-color="#38bdf8" />
    </linearGradient>
  </defs>
  <g clip-path="url(#c1-clip)">
    <rect width="256" height="256" fill="url(#c1-bg)" />
    <rect width="256" height="256" fill="url(#c1-ga)" />
    <rect width="256" height="256" fill="url(#c1-gr)" />
    <rect x="11" y="11" width="234" height="234" rx="47" fill="#ffffff" fill-opacity="0.04" stroke="#ffffff" stroke-opacity="0.10" />
    <ellipse cx="128" cy="14" rx="120" ry="54" fill="#ffffff" fill-opacity="0.12" />
  </g>
  <rect x="2" y="2" width="252" height="252" rx="56" fill="none" stroke="url(#c1-rim)" stroke-width="2.5" />
  <g transform="translate(128 128) scale(0.94) translate(-126.5 -128)">
    <path d="M99 71 L82 185" fill="none" stroke="url(#c1-stem)" stroke-width="19" stroke-linecap="round" />
    <path d="M146 71 L129 185" fill="none" stroke="url(#c1-stem)" stroke-width="19" stroke-linecap="round" />
    <path d="M61 94 L167 92 C170.5 92 172.5 95 171 98.5 L166 110 C165 112.5 162.5 114 159.5 114 L56 116 C52.5 116 50.5 113 52 109.5 L57 98 C58 95.5 59 94 61 94 Z" fill="url(#c1-agree)" />
    <path d="M55 144 L161 142 C164.5 142 166.5 145 165 148.5 L160 160 C159 162.5 156.5 164 153.5 164 L50 166 C46.5 166 44.5 163 46 159.5 L51 148 C52 145.5 53 144 55 144 Z" fill="url(#c1-argue)" />
    <rect x="181" y="74" width="22" height="108" rx="5" fill="url(#c1-cur)" />
  </g>
</svg>
```

---

### 方案二（备选）：Privilege Escalation · `$ → #` 提权阶梯

- **核心意象**：极简终端窗口内，左侧暗淡的普通用户提示符 `$` 经由一枚渐变动态箭头 `→` 跃升为右侧发光的超级管理员符号 `#`，叙事上直接诠释「从受平台算法摆布的普通用户，提权为自己话语权的管理员」。
- **优势**：故事性强，程序员一眼就能会心一笑，适合作为启动页插画、文档横幅或社媒分享图。
- **落选原因**：横向并排 3 个视觉元素（`$`、`→`、`#`）在 16×16 favicon 与 28×28 顶栏小尺寸下会被严重压缩，线条易糊成一团；且无法在图标层直观呈现「赞同/反对荧光笔」交互机制。

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256" role="img" aria-label="方案二：Privilege Escalation $ → # 提权阶梯">
  <defs>
    <linearGradient id="c2-bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#131c31" />
      <stop offset="100%" stop-color="#060913" />
    </linearGradient>
    <linearGradient id="c2-arrow" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#64748b" />
      <stop offset="50%" stop-color="#38bdf8" />
      <stop offset="100%" stop-color="#34d399" />
    </linearGradient>
    <linearGradient id="c2-root" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#34d399" />
      <stop offset="55%" stop-color="#e2e8f0" />
      <stop offset="100%" stop-color="#fb7185" />
    </linearGradient>
  </defs>
  <rect width="256" height="256" rx="58" fill="url(#c2-bg)" />
  <rect x="16" y="16" width="224" height="224" rx="44" fill="#ffffff" fill-opacity="0.04" stroke="#ffffff" stroke-opacity="0.14" stroke-width="2" />
  <!-- Terminal chrome dots -->
  <circle cx="48" cy="48" r="5" fill="#fb7185" fill-opacity="0.7" />
  <circle cx="66" cy="48" r="5" fill="#fbbf24" fill-opacity="0.7" />
  <circle cx="84" cy="48" r="5" fill="#34d399" fill-opacity="0.7" />
  <line x1="28" y1="68" x2="228" y2="68" stroke="#ffffff" stroke-opacity="0.09" stroke-width="1.5" />
  <!-- Muted $ user prompt -->
  <text x="40" y="166" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="68" font-weight="700" fill="#64748b" fill-opacity="0.72">$</text>
  <!-- Escalation arrow -->
  <path d="M98 144 H140 M128 131 L142 144 L128 157" fill="none" stroke="url(#c2-arrow)" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" />
  <!-- Glowing # root prompt -->
  <text x="156" y="170" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="84" font-weight="900" fill="url(#c2-root)">#</text>
</svg>
```

---

### 方案三（备选）：`sudo()` Speech Prompt · 命令行对话气泡

- **核心意象**：将社区讨论的「对话气泡」与命令行提示符 `>_` 融合，气泡尖角即是终端执行符，内部以代码花括号 `{#}` 包裹 root 标识，象征「把公共讨论写进不可篡改的开源代码库」。
- **优势**：兼具「发言/评论」与「开发者工具」双重联想，气质温和友善。
- **落选原因**：外框气泡 + 内部三字符 `{#}` 嵌套层级过多，高对比细节在小尺寸和 Maskable 圆形裁切中显得局促，视觉锐度不及方案一。

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256" role="img" aria-label="方案三：sudo() 命令行对话气泡">
  <defs>
    <linearGradient id="c3-bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#0f172a" />
      <stop offset="100%" stop-color="#050814" />
    </linearGradient>
    <linearGradient id="c3-bubble" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.22" />
      <stop offset="100%" stop-color="#6366f1" stop-opacity="0.12" />
    </linearGradient>
    <linearGradient id="c3-stroke" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#34d399" />
      <stop offset="50%" stop-color="#38bdf8" />
      <stop offset="100%" stop-color="#fb7185" />
    </linearGradient>
  </defs>
  <rect width="256" height="256" rx="58" fill="url(#c3-bg)" />
  <rect x="4" y="4" width="248" height="248" rx="54" fill="none" stroke="#ffffff" stroke-opacity="0.16" stroke-width="2" />
  <!-- Speech bubble with prompt chevron tail -->
  <path d="M58 58 H198 C210 58 218 66 218 78 V158 C218 170 210 178 198 178 H114 L78 206 L86 178 H58 C46 178 38 170 38 158 V78 C38 66 46 58 58 58 Z" fill="url(#c3-bubble)" stroke="url(#c3-stroke)" stroke-width="6" stroke-linejoin="round" />
  <!-- Inner {#} code discourse mark -->
  <text x="64" y="136" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="56" font-weight="800" fill="#34d399">{</text>
  <text x="108" y="139" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="64" font-weight="900" fill="#f8fafc">#</text>
  <text x="158" y="136" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="56" font-weight="800" fill="#fb7185">}</text>
  <!-- Prompt underscore accent -->
  <line x1="108" y1="156" x2="148" y2="156" stroke="#38bdf8" stroke-width="6" stroke-linecap="round" />
</svg>
```

---

### 方案评审矩阵

| 维度 | 方案一：Root Highlight `#▍`（选定） | 方案二：`$ → #` 提权阶梯 | 方案三：`sudo()` 对话气泡 |
| --- | :---: | :---: | :---: |
| 16px / 30px 小尺寸辨识度 | ★★★★★ | ★★★☆☆ | ★★★☆☆ |
| PWA Maskable 安全区适配 | ★★★★★ | ★★★☆☆ | ★★★★☆ |
| 产品核心交互（荧光笔评议）映射 | ★★★★★ | ★★☆☆☆ | ★★★☆☆ |
| Unix 极客基因与记忆点 | ★★★★★ | ★★★★★ | ★★★★☆ |
| Liquid Glass 亮/暗双主题融合度 | ★★★★★ | ★★★★☆ | ★★★★☆ |

---

## 3. 色彩与排版规范

### 色彩 Token

| 语义角色 | Hex / 渐变 | 用途 |
| --- | --- | --- |
| Terminal Glass Base | `#111b33 → #090e1c → #040710` | 图标基底、PWA 深色启动屏 |
| Agree Highlighter（赞同绿） | `#6ee7b7 → #34d399 → #10b981 → #059669` | `#` 上横划荧光笔、赞同正向氛围 |
| Argue Highlighter（反对红） | `#fda4af → #fb7185 → #f43f5e → #e11d48` | `#` 下横划荧光笔、反对争议氛围 |
| Terminal Cursor（终端光标蓝白） | `#f8fafc → #bae6fd → #38bdf8` | 闪烁块状光标 `▍`、边缘冷光反射 |
| Wordmark Ink（亮 / 暗） | `#0f172a` / `#f8fafc` | `Sudo` 等宽字标主文字 |
| Slogan Ink（亮 / 暗） | `#475569` / `#94a3b8` | 「做自己话语权的管理员」副标 |

### 字体栈

- **字标 `#Sudo`**：`"JetBrains Mono", "SF Mono", "Fira Code", ui-monospace, Menlo, Monaco, Consolas, monospace`，字重 `800`，字距微收（`-0.03em`）。
- **中文 Slogan**：`-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", system-ui, sans-serif`，字重 `500`，字距 `0.04em–0.08em`。

---

## 4. 交付物与前端组件 API

### 静态资产
- [`apps/web/public/icon.svg`](../apps/web/public/icon.svg)：`512×512` 圆角方形深色终端玻璃标志（PWA `any maskable` 安全区合规，含减动效降级的光标闪烁）。
- [`apps/web/public/logo.svg`](../apps/web/public/logo.svg)：`428×112` 完整横向字标锁合版（自适应 `prefers-color-scheme` 亮/暗模式）。
- [`apps/web/public/manifest.webmanifest`](../apps/web/public/manifest.webmanifest)：PWA 清单，`name`: `#Sudo · 做自己话语权的管理员`，`short_name`: `#Sudo`。
- [`apps/web/index.html`](../apps/web/index.html)：页面标题更新为 `#Sudo · 做自己话语权的管理员`。

### React `<Logo />` 组件

导入路径：`@/components/brand`（`apps/web/src/components/brand/index.ts`）

```tsx
import { Logo } from '@/components/brand'

// 移动端顶栏默认紧凑横版（宽 ~92px，390px 视口下留足空间）
<Logo variant="full" />

// 仅标志（适用于头像位、加载态、折叠栏）
<Logo variant="mark" size="md" />

// 登录页 / 关于页大号完整版（展示 Slogan）
<Logo variant="full" size="lg" showSlogan />
```

**Props 签名**：
```ts
export interface LogoProps {
  size?: 'sm' | 'md' | 'lg'       // 默认 'md'（sm: 26px, md: 30px, lg: 44px）
  variant?: 'mark' | 'full'       // 默认 'full'
  showSlogan?: boolean            // 默认 false（仅 variant='full' 时展示）
  className?: string
}
```

---

## 5. 工程标识保留边界

对外用户可见品牌统一为 **`#Sudo` · 做自己话语权的管理员**；为保持现有账本链兼容性与云端部署流水线稳定，以下内部技术标识保持不变：
- Monorepo 内部包名：`@ireport/core`、`@ireport/server`、`@ireport/web`
- GitHub 仓库与账本已更名为 `ChaiJohn216/sudo` 与 `ChaiJohn216/sudo-ledger`（旧名 `ireport` / `ireport-ledger` 由 GitHub 自动重定向）
- 容器与既有云资源标识：`Dockerfile`、Cloud Run 默认服务名 `ireport`、Secret Manager 密钥名 `ireport-*`
- 账本创世结构：`genesis.json`
