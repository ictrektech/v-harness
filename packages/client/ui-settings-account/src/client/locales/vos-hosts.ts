/** Desktop VOS settings entry copy. */

/** English desktop VOS copy. */
export const vosHostsEn = {
  title: 'VOS hosts',
  description: 'Manage VOS host accounts, applications, and models in the desktop VOS host manager.',
  openHosts: 'Open VOS hosts',
  miniTitle: 'MiniSkydive',
  miniDescription: 'Open MiniSkydive to configure screen and voice control.',
  openMiniSkydive: 'Open MiniSkydive',
  unavailable: 'Available only in the desktop application.',
  actionFailed: 'Could not open the window.',
} as const

/** Key union for desktop VOS copy. */
export type VosHostsKey = keyof typeof vosHostsEn

/** Simplified Chinese desktop VOS copy. */
export const vosHostsZh: Record<VosHostsKey, string> = {
  title: 'VOS 主机',
  description: '在桌面 VOS 主机管理器中管理主机账号、应用和模型。',
  openHosts: '打开 VOS 主机',
  miniTitle: 'MiniSkydive',
  miniDescription: '打开 MiniSkydive 配置屏幕与语音控制。',
  openMiniSkydive: '打开 MiniSkydive',
  unavailable: '仅在桌面应用中可用。',
  actionFailed: '无法打开窗口。',
}

/** Japanese copy. */
export const vosHostsJa: Record<VosHostsKey, string> = {
  title: 'VOS ホスト',
  description: 'デスクトップの VOS ホスト管理でホストアカウント、アプリ、モデルを管理します。',
  openHosts: 'VOS ホストを開く',
  miniTitle: 'MiniSkydive',
  miniDescription: 'MiniSkydive を開いて画面と音声の制御を設定します。',
  openMiniSkydive: 'MiniSkydive を開く',
  unavailable: 'デスクトップアプリでのみ利用できます。',
  actionFailed: 'ウィンドウを開けませんでした。',
}

/** Spanish copy. */
export const vosHostsEs: Record<VosHostsKey, string> = {
  title: 'Hosts VOS',
  description: 'Administra cuentas de hosts, aplicaciones y modelos en el gestor de hosts VOS de escritorio.',
  openHosts: 'Abrir hosts VOS',
  miniTitle: 'MiniSkydive',
  miniDescription: 'Abre MiniSkydive para configurar el control de pantalla y voz.',
  openMiniSkydive: 'Abrir MiniSkydive',
  unavailable: 'Solo está disponible en la aplicación de escritorio.',
  actionFailed: 'No se pudo abrir la ventana.',
}

/** French copy. */
export const vosHostsFr: Record<VosHostsKey, string> = {
  title: 'Hôtes VOS',
  description: 'Gérez les comptes d’hôtes, les applications et les modèles dans le gestionnaire d’hôtes VOS du bureau.',
  openHosts: 'Ouvrir les hôtes VOS',
  miniTitle: 'MiniSkydive',
  miniDescription: 'Ouvrez MiniSkydive pour configurer le contrôle de l’écran et de la voix.',
  openMiniSkydive: 'Ouvrir MiniSkydive',
  unavailable: 'Disponible uniquement dans l’application de bureau.',
  actionFailed: 'Impossible d’ouvrir la fenêtre.',
}

/** German copy. */
export const vosHostsDe: Record<VosHostsKey, string> = {
  title: 'VOS-Hosts',
  description: 'Verwalte VOS-Hostkonten, Anwendungen und Modelle im Desktop-VOS-Hostmanager.',
  openHosts: 'VOS-Hosts öffnen',
  miniTitle: 'MiniSkydive',
  miniDescription: 'Öffne MiniSkydive, um Bildschirm- und Sprachsteuerung einzurichten.',
  openMiniSkydive: 'MiniSkydive öffnen',
  unavailable: 'Nur in der Desktop-Anwendung verfügbar.',
  actionFailed: 'Das Fenster konnte nicht geöffnet werden.',
}

/** Russian copy. */
export const vosHostsRu: Record<VosHostsKey, string> = {
  title: 'Хосты VOS',
  description: 'Управляйте учётными записями хостов, приложениями и моделями в менеджере хостов VOS для настольного приложения.',
  openHosts: 'Открыть хосты VOS',
  miniTitle: 'MiniSkydive',
  miniDescription: 'Откройте MiniSkydive для настройки управления экраном и голосом.',
  openMiniSkydive: 'Открыть MiniSkydive',
  unavailable: 'Доступно только в настольном приложении.',
  actionFailed: 'Не удалось открыть окно.',
}

/** Portuguese copy. */
export const vosHostsPt: Record<VosHostsKey, string> = {
  title: 'Hosts VOS',
  description: 'Gerencie contas de hosts, aplicativos e modelos no gerenciador de hosts VOS do desktop.',
  openHosts: 'Abrir hosts VOS',
  miniTitle: 'MiniSkydive',
  miniDescription: 'Abra o MiniSkydive para configurar o controle de tela e voz.',
  openMiniSkydive: 'Abrir MiniSkydive',
  unavailable: 'Disponível apenas no aplicativo de desktop.',
  actionFailed: 'Não foi possível abrir a janela.',
}
