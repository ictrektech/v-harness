/** Desktop VOS settings entry copy. */

/** English desktop VOS copy. */
export const vosHostsEn = {
  title: 'VOS hosts',
  description: 'Manage VOS host accounts, applications, and models in the desktop VOS host manager.',
  openHosts: 'Open VOS hosts',
  miniTitle: 'MiniSkydive / Freefall',
  miniDescription: 'Open MiniSkydive / Freefall to configure screen and voice control.',
  openMiniSkydive: 'Open MiniSkydive / Freefall',
  unavailable: 'Available only in the desktop application.',
  actionFailed: 'Could not open the window.',
  sessionHost: 'VOS host',
  sessionHostAria: 'VOS host for this session',
  sessionHostPlaceholder: 'Select VOS host',
  sessionHostMissing: 'Unavailable host',
  sessionHostFailed: 'Could not change the VOS host.',
} as const

/** Key union for desktop VOS copy. */
export type VosHostsKey = keyof typeof vosHostsEn

/** Simplified Chinese desktop VOS copy. */
export const vosHostsZh: Record<VosHostsKey, string> = {
  title: 'VOS 主机',
  description: '在桌面 VOS 主机管理器中管理主机账号、应用和模型。',
  openHosts: '打开 VOS 主机',
  miniTitle: 'MiniSkydive / Freefall',
  miniDescription: '打开 MiniSkydive / Freefall 配置屏幕与语音控制。',
  openMiniSkydive: '打开 MiniSkydive / Freefall',
  unavailable: '仅在桌面应用中可用。',
  actionFailed: '无法打开窗口。',
  sessionHost: 'VOS 主机',
  sessionHostAria: '本会话的 VOS 主机',
  sessionHostPlaceholder: '选择 VOS 主机',
  sessionHostMissing: '主机不可用',
  sessionHostFailed: '切换 VOS 主机失败。',
}

/** Japanese copy. */
export const vosHostsJa: Record<VosHostsKey, string> = {
  title: 'VOS ホスト',
  description: 'デスクトップの VOS ホスト管理でホストアカウント、アプリ、モデルを管理します。',
  openHosts: 'VOS ホストを開く',
  miniTitle: 'MiniSkydive / Freefall',
  miniDescription: 'MiniSkydive / Freefall を開いて画面と音声の制御を設定します。',
  openMiniSkydive: 'MiniSkydive / Freefall を開く',
  unavailable: 'デスクトップアプリでのみ利用できます。',
  actionFailed: 'ウィンドウを開けませんでした。',
  sessionHost: 'VOS ホスト',
  sessionHostAria: 'このセッションの VOS ホスト',
  sessionHostPlaceholder: 'VOS ホストを選択',
  sessionHostMissing: '利用できないホスト',
  sessionHostFailed: 'VOS ホストを変更できませんでした。',
}

/** Spanish copy. */
export const vosHostsEs: Record<VosHostsKey, string> = {
  title: 'Hosts VOS',
  description: 'Administra cuentas de hosts, aplicaciones y modelos en el gestor de hosts VOS de escritorio.',
  openHosts: 'Abrir hosts VOS',
  miniTitle: 'MiniSkydive / Freefall',
  miniDescription: 'Abre MiniSkydive / Freefall para configurar el control de pantalla y voz.',
  openMiniSkydive: 'Abrir MiniSkydive / Freefall',
  unavailable: 'Solo está disponible en la aplicación de escritorio.',
  actionFailed: 'No se pudo abrir la ventana.',
  sessionHost: 'Host VOS',
  sessionHostAria: 'Host VOS de esta sesión',
  sessionHostPlaceholder: 'Selecciona un host VOS',
  sessionHostMissing: 'Host no disponible',
  sessionHostFailed: 'No se pudo cambiar el host VOS.',
}

/** French copy. */
export const vosHostsFr: Record<VosHostsKey, string> = {
  title: 'Hôtes VOS',
  description: 'Gérez les comptes d’hôtes, les applications et les modèles dans le gestionnaire d’hôtes VOS du bureau.',
  openHosts: 'Ouvrir les hôtes VOS',
  miniTitle: 'MiniSkydive / Freefall',
  miniDescription: 'Ouvrez MiniSkydive / Freefall pour configurer le contrôle de l’écran et de la voix.',
  openMiniSkydive: 'Ouvrir MiniSkydive / Freefall',
  unavailable: 'Disponible uniquement dans l’application de bureau.',
  actionFailed: 'Impossible d’ouvrir la fenêtre.',
  sessionHost: 'Hôte VOS',
  sessionHostAria: 'Hôte VOS de cette session',
  sessionHostPlaceholder: 'Sélectionner un hôte VOS',
  sessionHostMissing: 'Hôte indisponible',
  sessionHostFailed: 'Impossible de changer l’hôte VOS.',
}

/** German copy. */
export const vosHostsDe: Record<VosHostsKey, string> = {
  title: 'VOS-Hosts',
  description: 'Verwalte VOS-Hostkonten, Anwendungen und Modelle im Desktop-VOS-Hostmanager.',
  openHosts: 'VOS-Hosts öffnen',
  miniTitle: 'MiniSkydive / Freefall',
  miniDescription: 'Öffne MiniSkydive / Freefall, um Bildschirm- und Sprachsteuerung einzurichten.',
  openMiniSkydive: 'MiniSkydive / Freefall öffnen',
  unavailable: 'Nur in der Desktop-Anwendung verfügbar.',
  actionFailed: 'Das Fenster konnte nicht geöffnet werden.',
  sessionHost: 'VOS-Host',
  sessionHostAria: 'VOS-Host für diese Sitzung',
  sessionHostPlaceholder: 'VOS-Host auswählen',
  sessionHostMissing: 'Host nicht verfügbar',
  sessionHostFailed: 'VOS-Host konnte nicht geändert werden.',
}

/** Russian copy. */
export const vosHostsRu: Record<VosHostsKey, string> = {
  title: 'Хосты VOS',
  description: 'Управляйте учётными записями хостов, приложениями и моделями в менеджере хостов VOS для настольного приложения.',
  openHosts: 'Открыть хосты VOS',
  miniTitle: 'MiniSkydive / Freefall',
  miniDescription: 'Откройте MiniSkydive / Freefall для настройки управления экраном и голосом.',
  openMiniSkydive: 'Открыть MiniSkydive / Freefall',
  unavailable: 'Доступно только в настольном приложении.',
  actionFailed: 'Не удалось открыть окно.',
  sessionHost: 'Хост VOS',
  sessionHostAria: 'Хост VOS этой сессии',
  sessionHostPlaceholder: 'Выберите хост VOS',
  sessionHostMissing: 'Хост недоступен',
  sessionHostFailed: 'Не удалось изменить хост VOS.',
}

/** Portuguese copy. */
export const vosHostsPt: Record<VosHostsKey, string> = {
  title: 'Hosts VOS',
  description: 'Gerencie contas de hosts, aplicativos e modelos no gerenciador de hosts VOS do desktop.',
  openHosts: 'Abrir hosts VOS',
  miniTitle: 'MiniSkydive / Freefall',
  miniDescription: 'Abra o MiniSkydive / Freefall para configurar o controle de tela e voz.',
  openMiniSkydive: 'Abrir MiniSkydive / Freefall',
  unavailable: 'Disponível apenas no aplicativo de desktop.',
  actionFailed: 'Não foi possível abrir a janela.',
  sessionHost: 'Host VOS',
  sessionHostAria: 'Host VOS desta sessão',
  sessionHostPlaceholder: 'Selecione o host VOS',
  sessionHostMissing: 'Host indisponível',
  sessionHostFailed: 'Não foi possível alterar o host VOS.',
}
