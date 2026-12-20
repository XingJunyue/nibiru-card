/* 展台展品表 —— 在这里填作品，书架上的格子和台子的全息投影会一起更新
   ------------------------------------------------------------------
   · 书架一共 20 列、121 格。列从左到右是 A–T，每列从上往下编号 1、2、3…
     （进入展台后，每一格背板左下角都有小号编号，全息窗口底部也有格位图）
     A 列（左侧斜墙）：A1–A6，共 6 格
     B 列（左侧斜墙）：B1–B5，共 5 格
     C 列（左侧斜墙）：C1–C6，共 6 格
     D 列（左侧斜墙）：D1–D6，共 6 格
     E 列（正面墙）：E1–E7，共 7 格
     F 列（正面墙）：F1–F5，共 5 格
     G 列（正面墙）：G1–G6，共 6 格
     H 列（正面墙）：H1–H6，共 6 格
     I 列（正面墙）：I1–I7，共 7 格
     J 列（正面墙）：J1–J6，共 6 格
     K 列（正面墙）：K1–K6，共 6 格
     L 列（正面墙）：L1–L5，共 5 格
     M 列（正面墙）：M1–M6，共 6 格
     N 列（正面墙）：N1–N5，共 5 格
     O 列（正面墙）：O1–O6，共 6 格
     P 列（正面墙）：P1–P7，共 7 格
     Q 列（右侧斜墙）：Q1–Q7，共 7 格
     R 列（右侧斜墙）：R1–R5，共 5 格
     S 列（右侧斜墙）：S1–S7，共 7 格
     T 列（右侧斜墙）：T1–T7，共 7 格
   · 每件作品按格位编号写一条：
       image  图片路径（放在 assets/works/ 里，建议 webp/jpg，长边 1600px 以内）
              填了图，书架那一格会自动立一块展板，全息窗口里也显示这张图
       title  作品名        desc  一两句介绍        link  可选，点作品直达的链接
       note   可选，标题下方的小字备注
       lock   可选，密码锁：链接用密钥加密后存这里，输入正确密钥才能直达（让 Hark 帮你生成）
       version 可选，版本号（首页卡片上显示）   download 可选，安装包直链（首页卡片「下载」按钮）
       model  可选，填 'glass-cube' 就在书架上做成液态玻璃 3D 方块；不填就是一块平面展板
   · 没填的格子在全息窗口里显示「展位待布置」。
*/
window.NIBIRU_EXHIBITS = {
  /* 正中间那一格（J 列第 3 格）：Folia 播放器，书架上是液态玻璃 3D 方块，点一下直达 */
  'J3': { title: 'Folia 播放器', desc: '一个动态歌词播放器，支持 AI 主题生成。', note: '非原创 · 私人部署版', version: '私人版', image: 'assets/works/folia.png?v1', model: 'glass-cube',
          lock: {"salt":"6szp4ZUV8hJpAhV4NEnC8A==","iv":"gnuauT/cdwHKehfk","ct":"WMdMsgqYUO0ml5Vj59mS/qnn9OrFxLkLO+lc5bJbxAkyHlKcc0GCfMeJs0P3DEw+DnNaIhI5ZWU=","iter":60000} },

  /* J3 右边一格（K 列第 3 格）：留白，同样是液态玻璃方块，点一下直达 GitHub 仓库（不设密钥） */
  'K3': { title: '留白', desc: '一个温柔的屏幕时间守护：给刷个不停的应用设每日限额，到点就停；还有番茄钟、白噪音和睡前锁定。', note: '安卓应用 · 开源', image: 'assets/works/liubai.png?v1', model: 'glass-cube',
          link: 'https://github.com/XingJunyue/liubai', version: '1.126', download: 'https://github.com/XingJunyue/liubai/releases/download/build-126/liubai-1.126.apk' },

  /* K3 右边一格（L 列第 3 格）：知时，液态玻璃方块，点一下直达 GitHub 仓库（不设密钥） */
  'L3': { title: '知时', desc: '一个好看的课程表：一键导入教务课表，桌面小部件、待办提醒，十八套水墨皮肤，深浅色都有。', note: '安卓应用 · 开源', image: 'assets/works/zhishi.png?v1', model: 'glass-cube',
          link: 'https://github.com/XingJunyue/zhishi', version: '1.43', download: 'https://github.com/XingJunyue/zhishi/releases/download/build-43/zhishi-1.43.apk' },

  /* L3 右边一格（M 列第 3 格）：知时 AI Next，液态玻璃方块，点一下直达 GitHub 仓库 */
  'M3': { title: '知时 AI Next', desc: '知时 AI 的界面重做版：暖白底、液态玻璃面板和胶囊导航；AI 助手改成象牙纸风格，改动可逐项撤销，语音输入支持高精度识别。', note: '安卓应用 · 开源', image: 'assets/works/zhishi-ai-next.png?v1', model: 'glass-cube',
          link: 'https://github.com/XingJunyue/zhishi-ai-next', version: 'Next 39', download: 'https://github.com/XingJunyue/zhishi-ai-next/releases/download/next-39/zhishi-ai-next-39.apk' },

  /* M3 右边一格（N 列第 3 格）：错题本，液态玻璃方块（仓库私有，暂不放链接） */
  'N3': { title: '错题本', desc: '拍照录错题，裁剪、标错因，一题多图；FSRS 间隔复习、弱点分析和考前模式，助手一步步讲题，云端同步。', note: '安卓应用', image: 'assets/works/cuotiben.png?v1', model: 'glass-cube', version: '0.5.3' },

  /* 示例（把下面这行移到注释外面即生效）：
  'H1': { title: '作品名', desc: '一句话介绍', image: 'assets/works/h1.webp', link: 'https://example.com' },
  */
};

/* 首页「作品展示」轮播的截图（放在 assets/shots/ 里，竖屏手机截图），按顺序显示 */
window.NIBIRU_SHOTS = [
  { src: 'assets/shots/zhishi-1.webp', app: '知时', cap: '我的 · 水墨皮肤' },
  { src: 'assets/shots/zhishi-2.webp', app: '知时', cap: '日历' },
  { src: 'assets/shots/next-1.webp',   app: '知时 AI Next', cap: '待办' },
  { src: 'assets/shots/next-2.webp',   app: '知时 AI Next', cap: 'AI 助手' },
  { src: 'assets/shots/liubai-1.webp', app: '留白', cap: '今日额度' },
  { src: 'assets/shots/cuotiben-1.webp', app: '错题本', cap: '首页' },
  { src: 'assets/shots/folia-1.webp',  app: 'Folia 播放器', cap: '动态歌词' }
];
