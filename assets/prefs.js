/* Open X-Simulation (OXS): what the visitor chose for the site, on every page.
   - Theme: dark (the site's own look, and the default) or light. Kept in localStorage 'oxs.theme'; set on
     <html data-theme>. The light colours are in assets/theme.css; the canvases (globe, robots, code rain) listen
     for the 'oxs:theme' event on document and change their palette.
   - Language: en, zh, fr, ja, es, ko. Kept in localStorage 'oxs.lang'; without a choice the browser's language is
     used when it is one of the six, English otherwise.
     ?lang=xx in the address chooses as well (and is remembered).
   - The theme is dark unless the visitor switches to light with the button (that choice is remembered).
     ?theme=light|dark in the address shows a page that way once, without remembering it.
     The English text is in the HTML. An element with data-i18n="key" gets the text of that key, and
     data-i18n-attr="attribute:key; attribute:key" sets attributes. Scripts ask OXS_T(key, fallback, values) ({name}
     in the text is filled from values) and may listen for 'oxs:lang' on document; OXS_PREFS.date(...) writes a day
     the way the language does. Brand and product names (Open X-Simulation, MuJoCo, GitHub, ...) are not translated.
     The words of the home page and the sign-in page are below; the signed-in pages bring their own
     (assets/text-portal.js, through OXS_PREFS.add).
   - The two controls are put into the nav here, so every page gets the same ones. The language menu only appears on
     pages that have translated text.
   This file is loaded in <head>, before the page is drawn, so neither the theme nor the language flashes. */
(function () {
  'use strict';

  var LANGS = [
    { id: 'en', name: 'English', tag: 'EN' },
    { id: 'zh', name: '中文', tag: '中文', html: 'zh-CN' },
    { id: 'fr', name: 'Français', tag: 'FR' },
    { id: 'ja', name: '日本語', tag: '日本語' },
    { id: 'es', name: 'Español', tag: 'ES' },
    { id: 'ko', name: '한국어', tag: '한국어' }
  ];

  var TEXT = {
    en: {
      'nav.login': 'Login', 'nav.home': 'Home', 'nav.portal': 'Submission', 'nav.profile': 'Profile', 'nav.admin': 'Admin', 'nav.signout': 'Log out', 'nav.account': 'Your account', 'nav.off': 'Currently unavailable',
      'ui.light': 'Switch to light mode', 'ui.dark': 'Switch to dark mode', 'ui.lang': 'Language',
      'hero.sub': 'A Large-Scale Unified Simulation Dataset for Robot Learning',
      'hero.s1': 'Expression of interest', 'hero.s2': 'Pre-submission check', 'hero.s3': 'Data submission', 'hero.s4': 'Data verification', 'hero.s5': 'Authorship confirmation', 'hero.stages': 'Stages of contributing',
      'hero.open': 'Open now', 'hero.openuntil': 'Open now – {date}', 'hero.until': 'Open until {date}', 'hero.opens': 'Opens {date}', 'hero.tba': 'To be announced', 'hero.closed': 'Closed',
      'hero.t1': 'Open now – Feb 15', 'hero.t2': 'Jan 1 – Feb 15, 2027', 'hero.t3': 'Jan 1 – Feb 15, 2027', 'hero.t4': 'Feb 16 – Feb 28, 2027', 'hero.t5': 'Mar 1 – Mar 10, 2027',
      'hero.call': 'Call for Collaboration', 'hero.scroll': 'Scroll',
      'abs.h': 'Abstract',
      'abs.p': 'Open X-Embodiment brought real-robot data from many labs into a single format, and showed how much there is to gain from pooling data across institutions and robots. Today, labs everywhere generate robot data in simulation at scale, but simulators and data formats do not interoperate, so most of that data is only ever used by the lab that produced it. <strong>Open X-Simulation (OXS)</strong> connects these scattered datasets. Together with every participating team, we are defining one trajectory standard that makes action semantics, success labels and data provenance explicit, so that trajectories from different simulators and institutions can be trained on together and used directly to fine-tune policies or train large models. OXS is an open, ongoing collaboration, with teams across China, the United States, Europe and Australia already taking part.',
      'cfc.h': 'Call for Contributors',
      'cfc.lead': 'If your lab has at least 2 hours of simulated manipulation data, from any simulator, we would love to have you.',
      'cfc.sims': 'Simulators', 'cfc.bodies': 'Embodiments', 'cfc.yours': 'Yours',
      'body.single': 'Single arm', 'body.bimanual': 'Bimanual', 'body.mobile': 'Mobile manipulator', 'body.hand': 'Dexterous hand', 'body.humanoid': 'Humanoid',
      'cfc.note': 'The lists are examples, not limits.', 'cfc.cta': 'Tell us about your data →',
      'faq.h': 'FAQ',
      'faq.q1': 'Our dataset is small. Is it still useful?',
      'faq.a1': 'Yes, as long as it contains at least 2 hours of simulated manipulation data. A smaller dataset from a simulator or a robot that nobody else covers adds exactly the variety a unified dataset needs.',
      'faq.q2': 'Our simulator is not on the list. Can we still join?',
      'faq.a2': 'Yes. Data from any simulator is welcome, including in-house ones.',
      'faq.q3': 'How will our contribution be credited?',
      'faq.a3': 'The project will result in an academic paper, co-authored by its contributors (up to 5 authors per dataset).',
      'faq.q4': 'Who can I contact?',
      'faq.more': 'Something else you would like to ask?', 'faq.write': 'Write the email →',
      'apply.h': 'Expression of Interest',
      'apply.lead': 'Sign in and tell us about the data your lab would like to bring.',
      'apply.with': 'Sign in with', 'apply.idp': 'GitHub or ModelScope', 'apply.cta': 'Sign in to submit one →', 'apply.open': 'Submit an expression of interest →',
      'apply.what': 'What we ask first',
      'apply.i1': 'Lab or institution', 'apply.i2': 'Simulator(s)', 'apply.i3': 'Robots / embodiments', 'apply.i4': 'Rough data size (minimum 2 hours)', 'apply.i5': 'Task types',
      'login.title': 'Contributor sign in · Open X-Simulation (OXS)',
      'login.eyebrow': 'Contributors', 'login.h': 'Sign in',
      'login.lead': 'Use your GitHub or ModelScope account to sign in and contribute.',
      'login.github': 'Continue with GitHub', 'login.modelscope': 'Continue with ModelScope',
      'login.alt': 'The first sign-in creates your contributor account. We keep only the username, display name, picture and email address of the account you use.',
      'login.off': 'Contributor sign-in is not open yet.',
      'why.denied': 'Sign-in was cancelled.',
      'why.expired': 'That sign-in attempt ran out. Please try again.',
      'why.provider': 'The account provider did not confirm the sign-in. Please try again.',
      'why.unavailable': 'That sign-in option is not available at the moment.',
      'why.browser': 'This browser could not start the sign-in. Please try again.',
      'why.network': 'The sign-in service could not be reached. Check your connection and try again.',
      'why.server': 'Something went wrong on our side. Please try again.',
      'why.notyet': 'Sign-in is not available yet.',
      'why.nocrypto': 'This browser cannot sign in here.',
      'why.storage': 'Sign-in needs this site to be allowed to store data in the browser.'
    },

    zh: {
      'nav.login': '登录', 'nav.home': '首页', 'nav.portal': '提交', 'nav.profile': '个人资料', 'nav.admin': '管理', 'nav.signout': '退出登录', 'nav.account': '你的账号', 'nav.off': '暂未开放',
      'ui.light': '切换到浅色模式', 'ui.dark': '切换到深色模式', 'ui.lang': '语言',
      'hero.sub': '面向机器人学习的大规模统一仿真数据集',
      'hero.s1': '意向登记', 'hero.s2': '提交前检查', 'hero.s3': '数据提交', 'hero.s4': '数据验证', 'hero.s5': '署名确认', 'hero.stages': '贡献流程的各个阶段',
      'hero.open': '现已开放', 'hero.openuntil': '现已开放 – {date}', 'hero.until': '开放至 {date}', 'hero.opens': '{date} 开放', 'hero.tba': '时间待定', 'hero.closed': '已结束',
      'hero.t1': '现已开放 – 2月15日', 'hero.t2': '2027年1月1日 – 2月15日', 'hero.t3': '2027年1月1日 – 2月15日', 'hero.t4': '2027年2月16日 – 2月28日', 'hero.t5': '2027年3月1日 – 3月10日',
      'hero.call': '合作征集', 'hero.scroll': '向下滚动',
      'abs.h': '摘要',
      'abs.p': 'Open X-Embodiment 把来自众多实验室的真机数据统一到同一种格式，证明了跨机构、跨机器人汇集数据的巨大价值。如今，各地实验室都在仿真中大规模生成机器人数据，但仿真器与数据格式互不兼容，绝大部分数据只在产出它的实验室内部使用。<strong>Open X-Simulation（OXS）</strong>要把这些分散的数据集连接起来。我们与每一支参与团队共同制定统一的轨迹标准，明确动作语义、成功标签与数据来源，让来自不同仿真器、不同机构的轨迹可以放在一起训练，并直接用于策略微调或大模型训练。OXS 是一项开放、持续进行的合作，来自中国、美国、欧洲和澳大利亚的团队已经加入。',
      'cfc.h': '征集贡献者',
      'cfc.lead': '只要你的实验室有至少 2 小时的仿真操作数据，无论来自哪种仿真器，我们都欢迎你的加入。',
      'cfc.sims': '仿真器', 'cfc.bodies': '机器人形态', 'cfc.yours': '你的仿真器',
      'body.single': '单臂', 'body.bimanual': '双臂', 'body.mobile': '移动操作机器人', 'body.hand': '灵巧手', 'body.humanoid': '人形机器人',
      'cfc.note': '以上仅为示例，并非限制。', 'cfc.cta': '介绍一下你的数据 →',
      'faq.h': '常见问题',
      'faq.q1': '我们的数据集很小，还有用吗？',
      'faq.a1': '有用，只要包含至少 2 小时的仿真操作数据即可。一个来自别人尚未覆盖的仿真器或机器人的小数据集，带来的正是统一数据集所需要的多样性。',
      'faq.q2': '我们用的仿真器不在列表里，还能参加吗？',
      'faq.a2': '可以。任何仿真器的数据都欢迎，包括自研的仿真器。',
      'faq.q3': '我们的贡献会如何署名？',
      'faq.a3': '项目将产出一篇学术论文，由贡献者共同署名（每个数据集最多 5 位作者）。',
      'faq.q4': '可以联系谁？',
      'faq.more': '还有其他想问的吗？', 'faq.write': '写邮件 →',
      'apply.h': '意向登记',
      'apply.lead': '登录后，告诉我们你的实验室想带来哪些数据。',
      'apply.with': '登录方式', 'apply.idp': 'GitHub 或 ModelScope（魔搭）', 'apply.cta': '登录并提交意向登记 →', 'apply.open': '提交意向登记 →',
      'apply.what': '我们会先了解',
      'apply.i1': '实验室或机构', 'apply.i2': '仿真器', 'apply.i3': '机器人 / 形态', 'apply.i4': '大致的数据规模（最低 2 小时）', 'apply.i5': '任务类型',
      'login.title': '贡献者登录 · Open X-Simulation (OXS)',
      'login.eyebrow': '贡献者', 'login.h': '登录',
      'login.lead': '使用 GitHub 或 ModelScope（魔搭）账号登录并参与贡献。',
      'login.github': '使用 GitHub 继续', 'login.modelscope': '使用 ModelScope 继续',
      'login.alt': '首次登录即创建你的贡献者账号。我们只保存你所用账号的用户名、显示名称、头像和邮箱地址。',
      'login.off': '贡献者登录尚未开放。',
      'why.denied': '登录已取消。',
      'why.expired': '本次登录已过期，请重试。',
      'why.provider': '账号提供方未确认此次登录，请重试。',
      'why.unavailable': '该登录方式暂时不可用。',
      'why.browser': '浏览器未能发起登录，请重试。',
      'why.network': '无法连接登录服务，请检查网络后重试。',
      'why.server': '我们这边出了点问题，请重试。',
      'why.notyet': '登录功能尚未开放。',
      'why.nocrypto': '当前浏览器无法在此登录。',
      'why.storage': '登录需要允许本站在浏览器中存储数据。'
    },

    fr: {
      'nav.login': 'Connexion', 'nav.home': 'Accueil', 'nav.portal': 'Soumission', 'nav.profile': 'Profil', 'nav.admin': 'Admin', 'nav.signout': 'Se déconnecter', 'nav.account': 'Votre compte', 'nav.off': 'Indisponible pour le moment',
      'ui.light': 'Passer au mode clair', 'ui.dark': 'Passer au mode sombre', 'ui.lang': 'Langue',
      'hero.sub': 'Un jeu de données de simulation unifié à grande échelle pour l’apprentissage robotique',
      'hero.s1': 'Manifestation d’intérêt', 'hero.s2': 'Contrôle avant dépôt', 'hero.s3': 'Dépôt des données', 'hero.s4': 'Vérification des données', 'hero.s5': 'Confirmation des auteurs', 'hero.stages': 'Étapes de la contribution',
      'hero.open': 'Ouvert', 'hero.openuntil': 'Ouvert – {date}', 'hero.until': 'Jusqu’au {date}', 'hero.opens': 'Ouvre le {date}', 'hero.tba': 'À annoncer', 'hero.closed': 'Clos',
      'hero.t1': 'Ouvert – 15 févr.', 'hero.t2': '1 janv. – 15 févr. 2027', 'hero.t3': '1 janv. – 15 févr. 2027', 'hero.t4': '16 févr. – 28 févr. 2027', 'hero.t5': '1 mars – 10 mars 2027',
      'hero.call': 'Appel à collaboration', 'hero.scroll': 'Défiler',
      'abs.h': 'Résumé',
      'abs.p': 'Open X-Embodiment a réuni dans un format unique les données de robots réels de nombreux laboratoires, et montré tout ce que l’on gagne à mettre en commun les données entre institutions et entre robots. Aujourd’hui, des laboratoires du monde entier génèrent des données robotiques en simulation à grande échelle, mais les simulateurs et les formats de données ne sont pas interopérables : la plupart de ces données ne servent qu’au laboratoire qui les a produites. <strong>Open X-Simulation (OXS)</strong> relie ces jeux de données dispersés. Avec chaque équipe participante, nous définissons un standard de trajectoire unique qui rend explicites la sémantique des actions, les indicateurs de réussite et la provenance des données, afin que des trajectoires issues de simulateurs et d’institutions différents puissent servir ensemble à l’entraînement, et être utilisées directement pour affiner des politiques ou entraîner de grands modèles. OXS est une collaboration ouverte et continue, à laquelle participent déjà des équipes de Chine, des États-Unis, d’Europe et d’Australie.',
      'cfc.h': 'Appel à contributions',
      'cfc.lead': 'Si votre laboratoire dispose d’au moins 2 heures de données de manipulation simulées, quel que soit le simulateur, nous serions ravis de vous accueillir.',
      'cfc.sims': 'Simulateurs', 'cfc.bodies': 'Morphologies', 'cfc.yours': 'Le vôtre',
      'body.single': 'Bras unique', 'body.bimanual': 'Bimanuel', 'body.mobile': 'Manipulateur mobile', 'body.hand': 'Main dextre', 'body.humanoid': 'Humanoïde',
      'cfc.note': 'Ces listes sont des exemples, pas des limites.', 'cfc.cta': 'Parlez-nous de vos données →',
      'faq.h': 'FAQ',
      'faq.q1': 'Notre jeu de données est petit. Est-il quand même utile ?',
      'faq.a1': 'Oui, tant qu’il contient au moins 2 heures de données de manipulation simulées. Un petit jeu de données issu d’un simulateur ou d’un robot que personne d’autre ne couvre apporte précisément la diversité dont un jeu de données unifié a besoin.',
      'faq.q2': 'Notre simulateur ne figure pas dans la liste. Pouvons-nous quand même participer ?',
      'faq.a2': 'Oui. Les données de tout simulateur sont les bienvenues, y compris celles de simulateurs maison.',
      'faq.q3': 'Comment notre contribution sera-t-elle reconnue ?',
      'faq.a3': 'Le projet donnera lieu à un article scientifique, cosigné par ses contributeurs (jusqu’à 5 auteurs par jeu de données).',
      'faq.q4': 'Qui puis-je contacter ?',
      'faq.more': 'Une autre question ?', 'faq.write': 'Écrire un e-mail →',
      'apply.h': 'Manifestation d’intérêt',
      'apply.lead': 'Connectez-vous et parlez-nous des données que votre laboratoire souhaite apporter.',
      'apply.with': 'Se connecter avec', 'apply.idp': 'GitHub ou ModelScope', 'apply.cta': 'Se connecter pour la déposer →', 'apply.open': 'Déposer une manifestation d’intérêt →',
      'apply.what': 'Ce que nous demandons d’abord',
      'apply.i1': 'Laboratoire ou institution', 'apply.i2': 'Simulateur(s)', 'apply.i3': 'Robots / morphologies', 'apply.i4': 'Volume approximatif des données (minimum 2 heures)', 'apply.i5': 'Types de tâches',
      'login.title': 'Connexion des contributeurs · Open X-Simulation (OXS)',
      'login.eyebrow': 'Contributeurs', 'login.h': 'Connexion',
      'login.lead': 'Utilisez votre compte GitHub ou ModelScope pour vous connecter et contribuer.',
      'login.github': 'Continuer avec GitHub', 'login.modelscope': 'Continuer avec ModelScope',
      'login.alt': 'La première connexion crée votre compte de contributeur. Nous ne conservons que le nom d’utilisateur, le nom affiché, l’image et l’adresse e-mail du compte que vous utilisez.',
      'login.off': 'La connexion des contributeurs n’est pas encore ouverte.',
      'why.denied': 'La connexion a été annulée.',
      'why.expired': 'Cette tentative de connexion a expiré. Veuillez réessayer.',
      'why.provider': 'Le fournisseur du compte n’a pas confirmé la connexion. Veuillez réessayer.',
      'why.unavailable': 'Cette option de connexion n’est pas disponible pour le moment.',
      'why.browser': 'Ce navigateur n’a pas pu lancer la connexion. Veuillez réessayer.',
      'why.network': 'Le service de connexion est injoignable. Vérifiez votre connexion et réessayez.',
      'why.server': 'Une erreur s’est produite de notre côté. Veuillez réessayer.',
      'why.notyet': 'La connexion n’est pas encore disponible.',
      'why.nocrypto': 'Ce navigateur ne permet pas de se connecter ici.',
      'why.storage': 'La connexion nécessite que ce site soit autorisé à stocker des données dans le navigateur.'
    },

    ja: {
      'nav.login': 'ログイン', 'nav.home': 'ホーム', 'nav.portal': '提出', 'nav.profile': 'プロフィール', 'nav.admin': '管理', 'nav.signout': 'ログアウト', 'nav.account': 'アカウント', 'nav.off': '現在ご利用いただけません',
      'ui.light': 'ライトモードに切り替える', 'ui.dark': 'ダークモードに切り替える', 'ui.lang': '言語',
      'hero.sub': 'ロボット学習のための大規模統一シミュレーションデータセット',
      'hero.s1': '参加意向表明', 'hero.s2': '提出前チェック', 'hero.s3': 'データ提出', 'hero.s4': 'データ検証', 'hero.s5': '著者確認', 'hero.stages': '貢献までのステージ',
      'hero.open': '受付中', 'hero.openuntil': '受付中 – {date}', 'hero.until': '{date} まで', 'hero.opens': '{date} 開始', 'hero.tba': '日程未定', 'hero.closed': '終了',
      'hero.t1': '受付中 – 2月15日', 'hero.t2': '2027年1月1日 – 2月15日', 'hero.t3': '2027年1月1日 – 2月15日', 'hero.t4': '2027年2月16日 – 2月28日', 'hero.t5': '2027年3月1日 – 3月10日',
      'hero.call': 'コラボレーション募集', 'hero.scroll': 'スクロール',
      'abs.h': '概要',
      'abs.p': 'Open X-Embodiment は、多くの研究室の実機ロボットデータを一つのフォーマットにまとめ、機関やロボットの垣根を越えてデータを持ち寄ることの大きな価値を示しました。現在、世界中の研究室がシミュレーションで大規模にロボットデータを生成していますが、シミュレータやデータ形式には互換性がなく、その大半は生成した研究室の中でしか使われていません。<strong>Open X-Simulation（OXS）</strong>は、こうして散在するデータセットをつなぎます。参加するすべてのチームとともに、行動の意味、成功ラベル、データの来歴を明示する統一的な軌道標準を策定し、異なるシミュレータや機関の軌道をまとめて学習に用い、方策のファインチューニングや大規模モデルの学習にそのまま使えるようにします。OXS はオープンで継続的な共同プロジェクトであり、すでに中国、米国、欧州、オーストラリアのチームが参加しています。',
      'cfc.h': 'コントリビューター募集',
      'cfc.lead': '研究室に 2 時間以上のシミュレーションによるマニピュレーションデータがあれば、シミュレータを問わず、ぜひご参加ください。',
      'cfc.sims': 'シミュレータ', 'cfc.bodies': 'ロボット形態', 'cfc.yours': 'あなたの環境',
      'body.single': '単腕', 'body.bimanual': '双腕', 'body.mobile': 'モバイルマニピュレータ', 'body.hand': '多指ハンド', 'body.humanoid': 'ヒューマノイド',
      'cfc.note': '上記は例であり、これらに限りません。', 'cfc.cta': 'データについて教えてください →',
      'faq.h': 'よくある質問',
      'faq.q1': 'データセットが小さいのですが、それでも役に立ちますか？',
      'faq.a1': 'はい。2 時間以上のシミュレーションによるマニピュレーションデータであれば歓迎します。他の誰も扱っていないシミュレータやロボットの小さなデータセットこそ、統一データセットに必要な多様性をもたらします。',
      'faq.q2': '使っているシミュレータが一覧にありません。それでも参加できますか？',
      'faq.a2': 'はい。独自開発のものを含め、どのシミュレータのデータも歓迎します。',
      'faq.q3': '貢献はどのようにクレジットされますか？',
      'faq.a3': '本プロジェクトの成果は学術論文としてまとめ、コントリビューターが共著者となります（データセットあたり最大 5 名）。',
      'faq.q4': '問い合わせ先はどこですか？',
      'faq.more': 'ほかにご質問はありますか？', 'faq.write': 'メールを書く →',
      'apply.h': '参加意向表明',
      'apply.lead': 'サインインして、研究室が提供したいデータについて教えてください。',
      'apply.with': 'サインイン方法', 'apply.idp': 'GitHub または ModelScope', 'apply.cta': 'サインインして登録する →', 'apply.open': '参加意向を登録する →',
      'apply.what': '最初に伺うこと',
      'apply.i1': '研究室・所属機関', 'apply.i2': 'シミュレータ', 'apply.i3': 'ロボット / 形態', 'apply.i4': 'おおよそのデータ規模（最低 2 時間）', 'apply.i5': 'タスクの種類',
      'login.title': 'コントリビューター サインイン · Open X-Simulation (OXS)',
      'login.eyebrow': 'コントリビューター', 'login.h': 'サインイン',
      'login.lead': 'GitHub または ModelScope のアカウントでサインインして、貢献に参加できます。',
      'login.github': 'GitHub で続ける', 'login.modelscope': 'ModelScope で続ける',
      'login.alt': '初回のサインインでコントリビューターアカウントが作成されます。保存するのは、使用したアカウントのユーザー名、表示名、画像、メールアドレスのみです。',
      'login.off': 'コントリビューターのサインインはまだ開始していません。',
      'why.denied': 'サインインはキャンセルされました。',
      'why.expired': 'サインインの有効期限が切れました。もう一度お試しください。',
      'why.provider': 'アカウント提供元でサインインが確認されませんでした。もう一度お試しください。',
      'why.unavailable': 'このサインイン方法は現在ご利用いただけません。',
      'why.browser': 'このブラウザではサインインを開始できませんでした。もう一度お試しください。',
      'why.network': 'サインインサービスに接続できませんでした。接続を確認して、もう一度お試しください。',
      'why.server': 'こちら側で問題が発生しました。もう一度お試しください。',
      'why.notyet': 'サインインはまだご利用いただけません。',
      'why.nocrypto': 'このブラウザではサインインできません。',
      'why.storage': 'サインインには、このサイトがブラウザにデータを保存できる必要があります。'
    },

    es: {
      'nav.login': 'Acceder', 'nav.home': 'Inicio', 'nav.portal': 'Envío', 'nav.profile': 'Perfil', 'nav.admin': 'Admin', 'nav.signout': 'Cerrar sesión', 'nav.account': 'Tu cuenta', 'nav.off': 'No disponible por ahora',
      'ui.light': 'Cambiar a modo claro', 'ui.dark': 'Cambiar a modo oscuro', 'ui.lang': 'Idioma',
      'hero.sub': 'Un conjunto de datos de simulación unificado y a gran escala para el aprendizaje robótico',
      'hero.s1': 'Expresión de interés', 'hero.s2': 'Comprobación previa al envío', 'hero.s3': 'Envío de datos', 'hero.s4': 'Verificación de datos', 'hero.s5': 'Confirmación de autoría', 'hero.stages': 'Etapas de la contribución',
      'hero.open': 'Abierta', 'hero.openuntil': 'Abierta – {date}', 'hero.until': 'Hasta el {date}', 'hero.opens': 'Abre el {date}', 'hero.tba': 'Por anunciar', 'hero.closed': 'Cerrada',
      'hero.t1': 'Abierta – 15 feb', 'hero.t2': '1 ene – 15 feb 2027', 'hero.t3': '1 ene – 15 feb 2027', 'hero.t4': '16 feb – 28 feb 2027', 'hero.t5': '1 mar – 10 mar 2027',
      'hero.call': 'Convocatoria de colaboración', 'hero.scroll': 'Desplazar',
      'abs.h': 'Resumen',
      'abs.p': 'Open X-Embodiment reunió en un único formato los datos de robots reales de muchos laboratorios y demostró cuánto se gana al poner en común datos entre instituciones y entre robots. Hoy, laboratorios de todo el mundo generan datos robóticos en simulación a gran escala, pero los simuladores y los formatos de datos no son interoperables, de modo que la mayor parte de esos datos solo la usa el laboratorio que los produjo. <strong>Open X-Simulation (OXS)</strong> conecta estos conjuntos de datos dispersos. Junto con cada equipo participante, estamos definiendo un estándar único de trayectorias que hace explícitas la semántica de las acciones, las etiquetas de éxito y la procedencia de los datos, para que trayectorias de distintos simuladores e instituciones puedan usarse juntas en el entrenamiento y servir directamente para ajustar políticas o entrenar grandes modelos. OXS es una colaboración abierta y en curso, en la que ya participan equipos de China, Estados Unidos, Europa y Australia.',
      'cfc.h': 'Convocatoria de contribuciones',
      'cfc.lead': 'Si tu laboratorio tiene al menos 2 horas de datos de manipulación simulados, de cualquier simulador, nos encantaría contar contigo.',
      'cfc.sims': 'Simuladores', 'cfc.bodies': 'Morfologías', 'cfc.yours': 'El tuyo',
      'body.single': 'Brazo único', 'body.bimanual': 'Bimanual', 'body.mobile': 'Manipulador móvil', 'body.hand': 'Mano diestra', 'body.humanoid': 'Humanoide',
      'cfc.note': 'Las listas son ejemplos, no límites.', 'cfc.cta': 'Cuéntanos sobre tus datos →',
      'faq.h': 'Preguntas frecuentes',
      'faq.q1': 'Nuestro conjunto de datos es pequeño. ¿Sigue siendo útil?',
      'faq.a1': 'Sí, siempre que contenga al menos 2 horas de datos de manipulación simulados. Un conjunto pequeño procedente de un simulador o un robot que nadie más cubre aporta justo la variedad que necesita un conjunto de datos unificado.',
      'faq.q2': 'Nuestro simulador no está en la lista. ¿Podemos participar igualmente?',
      'faq.a2': 'Sí. Se aceptan datos de cualquier simulador, incluidos los de desarrollo propio.',
      'faq.q3': '¿Cómo se reconocerá nuestra contribución?',
      'faq.a3': 'El proyecto dará lugar a un artículo académico, con sus contribuidores como coautores (hasta 5 autores por conjunto de datos).',
      'faq.q4': '¿A quién puedo escribir?',
      'faq.more': '¿Tienes alguna otra pregunta?', 'faq.write': 'Escribir el correo →',
      'apply.h': 'Expresión de interés',
      'apply.lead': 'Inicia sesión y cuéntanos qué datos quiere aportar tu laboratorio.',
      'apply.with': 'Inicia sesión con', 'apply.idp': 'GitHub o ModelScope', 'apply.cta': 'Inicia sesión para presentarla →', 'apply.open': 'Presentar una expresión de interés →',
      'apply.what': 'Lo primero que pedimos',
      'apply.i1': 'Laboratorio o institución', 'apply.i2': 'Simulador(es)', 'apply.i3': 'Robots / morfologías', 'apply.i4': 'Tamaño aproximado de los datos (mínimo 2 horas)', 'apply.i5': 'Tipos de tareas',
      'login.title': 'Acceso de contribuidores · Open X-Simulation (OXS)',
      'login.eyebrow': 'Contribuidores', 'login.h': 'Iniciar sesión',
      'login.lead': 'Usa tu cuenta de GitHub o ModelScope para iniciar sesión y contribuir.',
      'login.github': 'Continuar con GitHub', 'login.modelscope': 'Continuar con ModelScope',
      'login.alt': 'El primer inicio de sesión crea tu cuenta de contribuidor. Solo guardamos el nombre de usuario, el nombre visible, la imagen y el correo electrónico de la cuenta que uses.',
      'login.off': 'El acceso para contribuidores aún no está abierto.',
      'why.denied': 'Se canceló el inicio de sesión.',
      'why.expired': 'Ese intento de inicio de sesión ha caducado. Inténtalo de nuevo.',
      'why.provider': 'El proveedor de la cuenta no confirmó el inicio de sesión. Inténtalo de nuevo.',
      'why.unavailable': 'Esa opción de inicio de sesión no está disponible en este momento.',
      'why.browser': 'Este navegador no pudo iniciar la sesión. Inténtalo de nuevo.',
      'why.network': 'No se pudo contactar con el servicio de inicio de sesión. Comprueba tu conexión e inténtalo de nuevo.',
      'why.server': 'Algo ha fallado por nuestra parte. Inténtalo de nuevo.',
      'why.notyet': 'El inicio de sesión aún no está disponible.',
      'why.nocrypto': 'Este navegador no puede iniciar sesión aquí.',
      'why.storage': 'Para iniciar sesión, este sitio necesita permiso para guardar datos en el navegador.'
    },

    ko: {
      'nav.login': '로그인', 'nav.home': '홈', 'nav.portal': '제출', 'nav.profile': '프로필', 'nav.admin': '관리', 'nav.signout': '로그아웃', 'nav.account': '내 계정', 'nav.off': '현재 이용 불가',
      'ui.light': '라이트 모드로 전환', 'ui.dark': '다크 모드로 전환', 'ui.lang': '언어',
      'hero.sub': '로봇 학습을 위한 대규모 통합 시뮬레이션 데이터셋',
      'hero.s1': '참여 의향서', 'hero.s2': '제출 전 점검', 'hero.s3': '데이터 제출', 'hero.s4': '데이터 검증', 'hero.s5': '저자 확인', 'hero.stages': '기여 단계',
      'hero.open': '진행 중', 'hero.openuntil': '진행 중 – {date}', 'hero.until': '{date}까지', 'hero.opens': '{date} 시작', 'hero.tba': '일정 미정', 'hero.closed': '종료',
      'hero.t1': '진행 중 – 2월 15일', 'hero.t2': '2027년 1월 1일 – 2월 15일', 'hero.t3': '2027년 1월 1일 – 2월 15일', 'hero.t4': '2027년 2월 16일 – 2월 28일', 'hero.t5': '2027년 3월 1일 – 3월 10일',
      'hero.call': '협력 모집', 'hero.scroll': '스크롤',
      'abs.h': '초록',
      'abs.p': 'Open X-Embodiment는 여러 연구실의 실제 로봇 데이터를 하나의 형식으로 모아, 기관과 로봇의 경계를 넘어 데이터를 함께 쓰는 것이 얼마나 큰 가치를 갖는지 보여 주었습니다. 오늘날 전 세계 연구실이 시뮬레이션으로 로봇 데이터를 대규모로 생성하고 있지만, 시뮬레이터와 데이터 형식이 서로 호환되지 않아 대부분의 데이터는 그것을 만든 연구실 안에서만 쓰입니다. <strong>Open X-Simulation(OXS)</strong>은 이렇게 흩어진 데이터셋을 연결합니다. 참여하는 모든 팀과 함께 행동의 의미, 성공 레이블, 데이터 출처를 명시하는 하나의 궤적 표준을 정의하여, 서로 다른 시뮬레이터와 기관의 궤적을 함께 학습에 사용하고 정책 미세 조정이나 대규모 모델 학습에 바로 활용할 수 있도록 합니다. OXS는 열려 있고 계속 진행 중인 협력 프로젝트로, 이미 중국, 미국, 유럽, 호주의 팀들이 참여하고 있습니다.',
      'cfc.h': '기여자 모집',
      'cfc.lead': '연구실에 최소 2시간 이상의 시뮬레이션 조작 데이터가 있다면, 시뮬레이터에 관계없이 참여를 환영합니다.',
      'cfc.sims': '시뮬레이터', 'cfc.bodies': '로봇 형태', 'cfc.yours': '여러분의 것',
      'body.single': '단일 팔', 'body.bimanual': '양팔', 'body.mobile': '모바일 매니퓰레이터', 'body.hand': '다지 핸드', 'body.humanoid': '휴머노이드',
      'cfc.note': '위 목록은 예시일 뿐 제한이 아닙니다.', 'cfc.cta': '데이터에 대해 알려 주세요 →',
      'faq.h': '자주 묻는 질문',
      'faq.q1': '데이터셋이 작은데 그래도 도움이 될까요?',
      'faq.a1': '네. 최소 2시간 이상의 시뮬레이션 조작 데이터가 포함되어 있다면 환영합니다. 다른 누구도 다루지 않는 시뮬레이터나 로봇에서 나온 작은 데이터셋이야말로 통합 데이터셋에 필요한 다양성을 더해 줍니다.',
      'faq.q2': '저희 시뮬레이터가 목록에 없는데 그래도 참여할 수 있나요?',
      'faq.a2': '네. 자체 개발한 시뮬레이터를 포함해 어떤 시뮬레이터의 데이터든 환영합니다.',
      'faq.q3': '기여는 어떻게 인정되나요?',
      'faq.a3': '프로젝트의 결과는 학술 논문으로 발표되며, 기여자들이 공동 저자로 참여합니다(데이터셋당 최대 5명).',
      'faq.q4': '누구에게 문의하면 되나요?',
      'faq.more': '다른 궁금한 점이 있으신가요?', 'faq.write': '이메일 쓰기 →',
      'apply.h': '참여 의향서',
      'apply.lead': '로그인한 뒤 연구실에서 제공하려는 데이터에 대해 알려 주세요.',
      'apply.with': '로그인 방법', 'apply.idp': 'GitHub 또는 ModelScope', 'apply.cta': '로그인하고 제출하기 →', 'apply.open': '참여 의향서 제출하기 →',
      'apply.what': '먼저 여쭤보는 내용',
      'apply.i1': '연구실 또는 기관', 'apply.i2': '시뮬레이터', 'apply.i3': '로봇 / 형태', 'apply.i4': '대략적인 데이터 규모 (최소 2시간)', 'apply.i5': '작업 유형',
      'login.title': '기여자 로그인 · Open X-Simulation (OXS)',
      'login.eyebrow': '기여자', 'login.h': '로그인',
      'login.lead': 'GitHub 또는 ModelScope 계정으로 로그인하여 기여할 수 있습니다.',
      'login.github': 'GitHub로 계속하기', 'login.modelscope': 'ModelScope로 계속하기',
      'login.alt': '처음 로그인하면 기여자 계정이 만들어집니다. 사용한 계정의 사용자 이름, 표시 이름, 사진, 이메일 주소만 보관합니다.',
      'login.off': '기여자 로그인은 아직 열리지 않았습니다.',
      'why.denied': '로그인이 취소되었습니다.',
      'why.expired': '로그인 시도가 만료되었습니다. 다시 시도해 주세요.',
      'why.provider': '계정 제공자가 로그인을 확인하지 않았습니다. 다시 시도해 주세요.',
      'why.unavailable': '해당 로그인 방법은 현재 사용할 수 없습니다.',
      'why.browser': '이 브라우저에서 로그인을 시작하지 못했습니다. 다시 시도해 주세요.',
      'why.network': '로그인 서비스에 연결할 수 없습니다. 네트워크를 확인한 뒤 다시 시도해 주세요.',
      'why.server': '저희 쪽에서 문제가 발생했습니다. 다시 시도해 주세요.',
      'why.notyet': '로그인은 아직 사용할 수 없습니다.',
      'why.nocrypto': '이 브라우저에서는 여기서 로그인할 수 없습니다.',
      'why.storage': '로그인하려면 이 사이트가 브라우저에 데이터를 저장할 수 있어야 합니다.'
    }
  };

  var root = document.documentElement;
  function get(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function put(k, v) { try { window.localStorage.setItem(k, v); } catch (e) {} }
  function known(id) { for (var i = 0; i < LANGS.length; i++) if (LANGS[i].id === id) return LANGS[i]; return null; }
  function fire(name, detail) {
    var ev;
    try { ev = new CustomEvent(name, { detail: detail }); } catch (e) { ev = document.createEvent('CustomEvent'); ev.initCustomEvent(name, false, false, detail); }
    document.dispatchEvent(ev);
  }

  // ── Theme ──
  var theme = get('oxs.theme') === 'light' ? 'light' : 'dark';
  var asked = /[?&]theme=(light|dark)\b/.exec(window.location.search || '');
  if (asked) theme = asked[1];             // for this page only: light is remembered only when chosen with the button
  function paintTheme() {
    root.setAttribute('data-theme', theme);
    var cs = document.querySelector('meta[name="color-scheme"]'), tc = document.querySelector('meta[name="theme-color"]');
    if (cs) cs.setAttribute('content', theme);
    if (tc) tc.setAttribute('content', theme === 'light' ? '#f5f7fb' : '#03050b');
  }
  function setTheme(t) {
    theme = t === 'light' ? 'light' : 'dark';
    put('oxs.theme', theme);
    paintTheme(); label();
    fire('oxs:theme', theme);
  }
  paintTheme();

  // ── Language ──
  // A page that is written for the team alone says so on its <html data-lang-only="en">: it reads in that language
  // whatever the visitor chose elsewhere (their choice is left as it was), and offers no menu of languages.
  var only = root.getAttribute('data-lang-only');
  if (!known(only)) only = null;
  function guess() {
    if (only) return only;
    var q = /[?&]lang=([a-z]{2})/i.exec(window.location.search || '');
    if (q && known(q[1].toLowerCase())) { put('oxs.lang', q[1].toLowerCase()); return q[1].toLowerCase(); }
    var s = get('oxs.lang');
    if (s && known(s)) return s;
    var list = (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || 'en']);
    for (var i = 0; i < list.length; i++) { var two = String(list[i]).slice(0, 2).toLowerCase(); if (known(two)) return two; }
    return 'en';
  }
  var lang = guess();
  function fill(text, values) {
    if (!values || text == null) return text;
    return String(text).replace(/\{(\w+)\}/g, function (m, k) { return values[k] != null ? values[k] : m; });
  }
  function T(key, fallback, values) {
    var d = TEXT[lang];
    if (d && d[key] != null) return fill(d[key], values);
    if (TEXT.en[key] != null) return fill(TEXT.en[key], values);
    return fallback != null ? fill(fallback, values) : key;
  }
  // More words, from a page's own file: { en: { key: text }, zh: { ... }, ... }
  function add(more) {
    Object.keys(more || {}).forEach(function (id) {
      if (!TEXT[id]) return;
      Object.keys(more[id]).forEach(function (k) { TEXT[id][k] = more[id][k]; });
    });
    if (document.readyState !== 'loading') paintLang();
  }
  // A day the way the language writes it: '2027-03-01' or a time in ms → '1 Mar 2027', '2027年3月1日', '1 mars 2027'
  var DATE_TAG = { en: 'en-GB', zh: 'zh-CN', fr: 'fr-FR', ja: 'ja-JP', es: 'es-ES', ko: 'ko-KR' };
  var EN_MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var STAGE_DATES = {
    eoi: { opens: '2026-12-08', closes: '2027-02-15' },
    precheck: { opens: '2027-01-01', closes: '2027-02-15' },
    submission: { opens: '2027-01-01', closes: '2027-02-15' },
    verification: { opens: '2027-02-16', closes: '2027-02-28' },
    authorship: { opens: '2027-03-01', closes: '2027-03-10' }
  };
  function parseIso(v) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v || '');
    return m ? [+m[1], +m[2], +m[3]] : null;
  }
  function date(v) {
    var d = null, m;
    if (typeof v === 'number') d = new Date(v);
    else if ((m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v || ''))) d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    if (!d || isNaN(d.getTime())) return '';
    try { return d.toLocaleDateString(DATE_TAG[lang] || 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }); }
    catch (e) { return d.toISOString().slice(0, 10); }
  }
  function dayMonth(iso) {
    var p = parseIso(iso);
    if (!p) return '';
    if (lang === 'en') return EN_MON[p[1] - 1] + ' ' + p[2];
    if (lang === 'zh' || lang === 'ja') return p[1] + '月' + p[2] + '日';
    if (lang === 'ko') return p[1] + '월 ' + p[2] + '일';
    var d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
    try { return d.toLocaleDateString(DATE_TAG[lang] || 'en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }); }
    catch (e) { return EN_MON[p[1] - 1] + ' ' + p[2]; }
  }
  function range(a, b) {
    var s = parseIso(a), e = parseIso(b);
    if (!s || !e) return s ? date(a) : e ? date(b) : '';
    if (lang === 'en') {
      return s[0] === e[0]
        ? EN_MON[s[1] - 1] + ' ' + s[2] + ' – ' + EN_MON[e[1] - 1] + ' ' + e[2] + ', ' + e[0]
        : EN_MON[s[1] - 1] + ' ' + s[2] + ', ' + s[0] + ' – ' + EN_MON[e[1] - 1] + ' ' + e[2] + ', ' + e[0];
    }
    if (lang === 'zh' || lang === 'ja') {
      return s[0] === e[0]
        ? s[0] + '年' + s[1] + '月' + s[2] + '日 – ' + e[1] + '月' + e[2] + '日'
        : s[0] + '年' + s[1] + '月' + s[2] + '日 – ' + e[0] + '年' + e[1] + '月' + e[2] + '日';
    }
    if (lang === 'ko') {
      return s[0] === e[0]
        ? s[0] + '년 ' + s[1] + '월 ' + s[2] + '일 – ' + e[1] + '월 ' + e[2] + '일'
        : s[0] + '년 ' + s[1] + '월 ' + s[2] + '일 – ' + e[0] + '년 ' + e[1] + '월 ' + e[2] + '일';
    }
    return s[0] === e[0] ? dayMonth(a) + ' – ' + date(b) : date(a) + ' – ' + date(b);
  }
  function paintLang() {
    var L = known(lang);
    root.setAttribute('lang', L.html || L.id);
    var els = document.querySelectorAll('[data-i18n]'), i, v;
    for (i = 0; i < els.length; i++) {
      v = T(els[i].getAttribute('data-i18n'), null);
      if (v == null) continue;
      if (v.indexOf('<') >= 0) els[i].innerHTML = v; else els[i].textContent = v;   // the texts above are ours; a few carry <strong>
    }
    els = document.querySelectorAll('[data-i18n-attr]');
    for (i = 0; i < els.length; i++) {
      els[i].getAttribute('data-i18n-attr').split(';').forEach(function (pair) {
        var p = pair.split(':'); if (p.length === 2) els[i].setAttribute(p[0].trim(), T(p[1].trim()));
      });
    }
  }
  function setLang(id) {
    if (!known(id)) return;
    lang = id; put('oxs.lang', id);
    paintLang(); label();
    fire('oxs:lang', lang);
  }
  root.setAttribute('lang', known(lang).html || lang);

  // ── The two controls in the nav ──
  var ICON = {
    globe: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.4"/><path d="M2.6 10h14.8M10 2.6c2.3 2 3.5 4.5 3.5 7.4s-1.2 5.4-3.5 7.4c-2.3-2-3.5-4.5-3.5-7.4S7.7 4.600 10 2.600z"/></svg>',
    down: '<svg class="chev" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.500 6 8l3.500-3.500"/></svg>',
    sun: '<svg class="i-sun" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="3.4"/><path d="M10 1.800v2.200M10 16v2.200M1.800 10H4M16 10h2.200M4.200 4.200l1.600 1.600M14.200 14.200l1.600 1.600M4.200 15.800l1.600-1.600M14.200 5.800l1.600-1.600"/></svg>',
    moon: '<svg class="i-moon" viewBox="0 0 20 20" aria-hidden="true"><path d="M16.600 12.300A7.200 7.200 0 0 1 7.700 3.400a7.200 7.200 0 1 0 8.900 8.900z"/></svg>'
  };
  var box = null, langBtn = null, menu = null, themeBtn = null;
  function label() {
    if (!box) return;
    if (themeBtn) { var s = T(theme === 'light' ? 'ui.dark' : 'ui.light'); themeBtn.setAttribute('aria-label', s); themeBtn.title = s; }
    if (langBtn) {
      langBtn.querySelector('span').textContent = known(lang).tag;
      langBtn.setAttribute('aria-label', T('ui.lang') + ': ' + known(lang).name);
      Array.prototype.forEach.call(menu.children, function (li) { li.setAttribute('aria-selected', li.getAttribute('data-lang') === lang ? 'true' : 'false'); });
    }
  }
  function shut() { if (menu && !menu.hidden) { menu.hidden = true; langBtn.setAttribute('aria-expanded', 'false'); } }
  function build() {
    var links = document.querySelector('.nav .nav-links');
    if (!links || box) return;
    box = document.createElement('div'); box.className = 'prefs';
    if (document.querySelector('[data-i18n]') && !only) {
      var wrap = document.createElement('div'); wrap.className = 'lang';
      langBtn = document.createElement('button'); langBtn.type = 'button'; langBtn.className = 'pref-btn lang-btn';
      langBtn.setAttribute('aria-haspopup', 'listbox'); langBtn.setAttribute('aria-expanded', 'false');
      langBtn.innerHTML = ICON.globe + '<span></span>' + ICON.down;
      menu = document.createElement('ul'); menu.className = 'lang-menu'; menu.setAttribute('role', 'listbox'); menu.hidden = true;
      LANGS.forEach(function (L) {
        var li = document.createElement('li'); li.setAttribute('role', 'option'); li.setAttribute('data-lang', L.id); li.tabIndex = -1;
        li.setAttribute('lang', L.html || L.id); li.textContent = L.name;
        menu.appendChild(li);
      });
      langBtn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        var open = menu.hidden; menu.hidden = !open; langBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (open) { var cur = menu.querySelector('[aria-selected="true"]'); if (cur) cur.focus(); }
      });
      menu.addEventListener('click', function (ev) {
        var li = ev.target.closest ? ev.target.closest('[data-lang]') : null;
        if (li) { setLang(li.getAttribute('data-lang')); shut(); langBtn.focus(); }
      });
      menu.addEventListener('keydown', function (ev) {
        var li = document.activeElement, k = ev.key;
        if (k === 'Escape') { shut(); langBtn.focus(); }
        else if (k === 'Enter' || k === ' ') { ev.preventDefault(); if (li && li.getAttribute('data-lang')) { setLang(li.getAttribute('data-lang')); shut(); langBtn.focus(); } }
        else if (k === 'ArrowDown' || k === 'ArrowUp') {
          ev.preventDefault();
          var n = k === 'ArrowDown' ? (li.nextElementSibling || menu.firstElementChild) : (li.previousElementSibling || menu.lastElementChild);
          n.focus();
        }
      });
      document.addEventListener('click', shut);
      document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') shut(); });
      wrap.appendChild(langBtn); wrap.appendChild(menu); box.appendChild(wrap);
    }
    themeBtn = document.createElement('button'); themeBtn.type = 'button'; themeBtn.className = 'pref-btn theme-btn';
    themeBtn.innerHTML = ICON.sun + ICON.moon;
    themeBtn.addEventListener('click', function () { setTheme(theme === 'light' ? 'dark' : 'light'); });
    box.appendChild(themeBtn);
    // Last but one: the page's own links first, then these, then the sign-in / sign-out button.
    var cta = links.querySelector('.nav-cta, .nav-me');
    links.insertBefore(box, cta && cta.parentNode === links ? cta : null);
    label();
  }

  function ready() { paintLang(); build(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready); else ready();

  window.OXS_T = T;
  window.OXS_PREFS = {
    theme: function () { return theme; }, setTheme: setTheme,
    lang: function () { return lang; }, setLang: setLang,
    langs: LANGS.map(function (L) { return L.id; }),
    add: add, date: date, dayMonth: dayMonth, range: range, stageDates: STAGE_DATES,
    paint: paintLang          // for a script that has just put new [data-i18n] elements on the page
  };
})();
