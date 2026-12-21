/** Desktop VOS settings entry copy. */

/** English desktop VOS copy. */
export const vosHostsEn = {
  title: 'VOS',
  description: 'Manage VOS host accounts, applications, and models in the desktop VOS host manager, or open MiniSkydive to configure screen and voice control.',
  openHosts: 'Open VOS hosts',
  openMiniSkydive: 'Open MiniSkydive',
  unavailable: 'VOS host management is available only in the desktop application.',
  actionFailed: 'Could not open the window.',
} as const

/** Key union for desktop VOS copy. */
export type VosHostsKey = keyof typeof vosHostsEn

/** Simplified Chinese desktop VOS copy. */
export const vosHostsZh: Record<VosHostsKey, string> = {
  title: 'VOS',
  description: '在桌面 VOS 主机管理器中管理主机账号、应用和模型，或打开 MiniSkydive 配置屏幕与语音控制。',
  openHosts: '打开 VOS 主机',
  openMiniSkydive: '打开 MiniSkydive',
  unavailable: 'VOS 主机管理仅在桌面应用中可用。',
  actionFailed: '无法打开窗口。',
}

/** Japanese copy. */
export const vosHostsJa: Record<VosHostsKey, string> = {
  title: 'VOS',
  description: 'デスクトップの VOS ホスト管理でホストアカウント、アプリ、モデルを管理するか、MiniSkydive を開いて画面と音声の制御を設定します。',
  openHosts: 'VOS ホストを開く',
  openMiniSkydive: 'MiniSkydive を開く',
  unavailable: 'VOS ホスト管理はデスクトップアプリでのみ利用できます。',
  actionFailed: 'ウィンドウを開けませんでした。',
}

/** Spanish copy. */
export const vosHostsEs: Record<VosHostsKey, string> = {
  title: 'VOS',
  description: 'Administra cuentas de hosts, aplicaciones y modelos en el gestor de hosts VOS de escritorio, o abre MiniSkydive para configurar el control de pantalla y voz.',
  openHosts: 'Abrir hosts VOS',
  openMiniSkydive: 'Abrir MiniSkydive',
  unavailable: 'La gestión de hosts VOS solo está disponible en la aplicación de escritorio.',
  actionFailed: 'No se pudo abrir la ventana.',
}

/** French copy. */
export const vosHostsFr: Record<VosHostsKey, string> = {
  title: 'VOS',
  description: 'Gérez les comptes d’hôtes, les applications et les modèles dans le gestionnaire d’hôtes VOS du bureau, ou ouvrez MiniSkydive pour configurer le contrôle de l’écran et de la voix.',
  openHosts: 'Ouvrir les hôtes VOS',
  openMiniSkydive: 'Ouvrir MiniSkydive',
  unavailable: 'La gestion des hôtes VOS est disponible uniquement dans l’application de bureau.',
  actionFailed: 'Impossible d’ouvrir la fenêtre.',
}

/** German copy. */
export const vosHostsDe: Record<VosHostsKey, string> = {
  title: 'VOS',
  description: 'Verwalte VOS-Hostkonten, Anwendungen und Modelle im Desktop-VOS-Hostmanager oder öffne MiniSkydive, um Bildschirm- und Sprachsteuerung einzurichten.',
  openHosts: 'VOS-Hosts öffnen',
  openMiniSkydive: 'MiniSkydive öffnen',
  unavailable: 'Die VOS-Hostverwaltung ist nur in der Desktop-Anwendung verfügbar.',
  actionFailed: 'Das Fenster konnte nicht geöffnet werden.',
}

/** Russian copy. */
export const vosHostsRu: Record<VosHostsKey, string> = {
  title: 'VOS',
  description: 'Управляйте учётными записями хостов, приложениями и моделями в менеджере хостов VOS для настольного приложения или откройте MiniSkydive для настройки управления экраном и голосом.',
  openHosts: 'Открыть хосты VOS',
  openMiniSkydive: 'Открыть MiniSkydive',
  unavailable: 'Управление хостами VOS доступно только в настольном приложении.',
  actionFailed: 'Не удалось открыть окно.',
}

/** Portuguese copy. */
export const vosHostsPt: Record<VosHostsKey, string> = {
  title: 'VOS',
  description: 'Gerencie contas de hosts, aplicativos e modelos no gerenciador de hosts VOS do desktop ou abra o MiniSkydive para configurar o controle de tela e voz.',
  openHosts: 'Abrir hosts VOS',
  openMiniSkydive: 'Abrir MiniSkydive',
  unavailable: 'O gerenciamento de hosts VOS está disponível apenas no aplicativo de desktop.',
  actionFailed: 'Não foi possível abrir a janela.',
}
