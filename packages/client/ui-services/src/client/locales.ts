/**
 * `uiServices` namespace dictionaries, and the namespace's declaration.
 *
 * The namespace merge lives with its key set so that any module naming
 * `TranslateNS<'uiServices'>` or `PropsLocale<'uiServices'>` needs only this
 * file, whichever entry a program loads first.
 */
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Services tab type name, guide entry, row states, and failure lines. */
    uiServices: UiServicesKey
  }
}

/** Simplified Chinese dictionary and key-set source of truth. */
export const zh = {
  'shortcut.noSession': '请先选择会话',
  'type.label': '服务',
  'guide.title': '我的服务',
  'guide.description': '查看并打开你在环境里启动的 Web 服务',
  loading: '正在读取…',
  empty: '还没有登记服务。在终端里运行：vh-service run --name 我的应用 --port 3004 -- 你的启动命令',
  running: '运行中',
  stopped: '已停止',
  open: '打开',
  restart: '重启',
  stop: '停止',
  restarting: '重启中…',
  stopping: '停止中…',
  'error.unavailable': '读取失败：{message}',
  'action.failed': '操作失败：{message}',
  start: '启动',
  starting: '启动中…',
  remove: '删除',
  removing: '删除中…',
  more: '更多操作',
  removeConfirm: '删除服务「{name}」的登记？',
} satisfies Record<string, string>

/** Services dictionary key union. */
export type UiServicesKey = keyof typeof zh

/** English dictionary, checked against the Chinese key set. */
export const en = {
  'shortcut.noSession': 'Select a session first',
  'type.label': 'Services',
  'guide.title': 'My services',
  'guide.description': 'See and open the web services you started in this environment',
  loading: 'Reading…',
  empty: 'No services registered yet. Run in a terminal: vh-service run --name myapp --port 3004 -- your-command',
  running: 'Running',
  stopped: 'Stopped',
  open: 'Open',
  restart: 'Restart',
  stop: 'Stop',
  restarting: 'Restarting…',
  stopping: 'Stopping…',
  'error.unavailable': 'Read failed: {message}',
  'action.failed': 'Action failed: {message}',
  start: 'Start',
  starting: 'Starting…',
  remove: 'Remove',
  removing: 'Removing…',
  more: 'More actions',
  removeConfirm: 'Remove the registration for "{name}"?',
} satisfies Record<UiServicesKey, string>

/** Japanese dictionary, checked against the English keys. */
export const ja = {
  'shortcut.noSession': '先にセッションを選択してください',
  'type.label': 'サービス',
  'guide.title': 'マイサービス',
  'guide.description': 'この環境で起動した Web サービスを確認して開きます',
  loading: '読み込み中…',
  empty: 'サービスはまだ登録されていません。ターミナルで実行してください：vh-service run --name myapp --port 3004 -- your-command',
  running: '実行中',
  stopped: '停止中',
  open: '開く',
  restart: '再起動',
  stop: '停止',
  restarting: '再起動中…',
  stopping: '停止中…',
  'error.unavailable': '読み込みに失敗しました：{message}',
  'action.failed': '操作に失敗しました：{message}',
  start: '起動',
  starting: '起動中…',
  remove: '削除',
  removing: '削除中…',
  more: 'その他の操作',
  removeConfirm: '「{name}」の登録を削除しますか？',
} satisfies Record<UiServicesKey, string>

/** Spanish dictionary, checked against the English keys. */
export const es = {
  'shortcut.noSession': 'Seleccione primero una sesión',
  'type.label': 'Servicios',
  'guide.title': 'Mis servicios',
  'guide.description': 'Vea y abra los servicios web que inició en este entorno',
  loading: 'Leyendo…',
  empty: 'Aún no hay servicios registrados. Ejecute en una terminal: vh-service run --name myapp --port 3004 -- your-command',
  running: 'En ejecución',
  stopped: 'Detenido',
  open: 'Abrir',
  restart: 'Reiniciar',
  stop: 'Detener',
  restarting: 'Reiniciando…',
  stopping: 'Deteniendo…',
  'error.unavailable': 'Error de lectura: {message}',
  'action.failed': 'Error en la acción: {message}',
  start: 'Iniciar',
  starting: 'Iniciando…',
  remove: 'Eliminar',
  removing: 'Eliminando…',
  more: 'Más acciones',
  removeConfirm: '¿Eliminar el registro de «{name}»?',
} satisfies Record<UiServicesKey, string>

/** French dictionary, checked against the English keys. */
export const fr = {
  'shortcut.noSession': "Sélectionnez d'abord une session",
  'type.label': 'Services',
  'guide.title': 'Mes services',
  'guide.description': 'Voyez et ouvrez les services web que vous avez démarrés dans cet environnement',
  loading: 'Lecture…',
  empty: "Aucun service enregistré pour l'instant. Exécutez dans un terminal : vh-service run --name myapp --port 3004 -- your-command",
  running: "En cours d'exécution",
  stopped: 'Arrêté',
  open: 'Ouvrir',
  restart: 'Redémarrer',
  stop: 'Arrêter',
  restarting: 'Redémarrage…',
  stopping: 'Arrêt en cours…',
  'error.unavailable': 'Échec de la lecture : {message}',
  'action.failed': "L'action a échoué : {message}",
  start: 'Démarrer',
  starting: 'Démarrage…',
  remove: 'Supprimer',
  removing: 'Suppression…',
  more: 'Plus d\'actions',
  removeConfirm: 'Supprimer l\'enregistrement de « {name} » ?',
} satisfies Record<UiServicesKey, string>

/** German dictionary, checked against the English keys. */
export const de = {
  'shortcut.noSession': 'Wählen Sie zuerst eine Sitzung aus',
  'type.label': 'Dienste',
  'guide.title': 'Meine Dienste',
  'guide.description': 'Sehen und öffnen Sie die Webdienste, die Sie in dieser Umgebung gestartet haben',
  loading: 'Wird gelesen…',
  empty: 'Noch keine Dienste registriert. Führen Sie in einem Terminal aus: vh-service run --name myapp --port 3004 -- your-command',
  running: 'Läuft',
  stopped: 'Beendet',
  open: 'Öffnen',
  restart: 'Neustart',
  stop: 'Beenden',
  restarting: 'Neustart läuft…',
  stopping: 'Beenden läuft…',
  'error.unavailable': 'Lesen fehlgeschlagen: {message}',
  'action.failed': 'Aktion fehlgeschlagen: {message}',
  start: 'Starten',
  starting: 'Start läuft…',
  remove: 'Entfernen',
  removing: 'Entfernen läuft…',
  more: 'Weitere Aktionen',
  removeConfirm: 'Registrierung von „{name}“ entfernen?',
} satisfies Record<UiServicesKey, string>

/** Russian dictionary, checked against the English keys. */
export const ru = {
  'shortcut.noSession': 'Сначала выберите сеанс',
  'type.label': 'Сервисы',
  'guide.title': 'Мои сервисы',
  'guide.description': 'Просматривайте и открывайте веб-сервисы, запущенные в этой среде',
  loading: 'Чтение…',
  empty: 'Сервисы ещё не зарегистрированы. Выполните в терминале: vh-service run --name myapp --port 3004 -- your-command',
  running: 'Работает',
  stopped: 'Остановлен',
  open: 'Открыть',
  restart: 'Перезапустить',
  stop: 'Остановить',
  restarting: 'Перезапуск…',
  stopping: 'Остановка…',
  'error.unavailable': 'Не удалось прочитать: {message}',
  'action.failed': 'Не удалось выполнить действие: {message}',
  start: 'Запустить',
  starting: 'Запуск…',
  remove: 'Удалить',
  removing: 'Удаление…',
  more: 'Другие действия',
  removeConfirm: 'Удалить регистрацию «{name}»?',
} satisfies Record<UiServicesKey, string>

/** Portuguese dictionary, checked against the English keys. */
export const pt = {
  'shortcut.noSession': 'Selecione uma sessão primeiro',
  'type.label': 'Serviços',
  'guide.title': 'Meus serviços',
  'guide.description': 'Veja e abra os serviços web que você iniciou neste ambiente',
  loading: 'Lendo…',
  empty: 'Nenhum serviço registrado ainda. Execute em um terminal: vh-service run --name myapp --port 3004 -- your-command',
  running: 'Em execução',
  stopped: 'Parado',
  open: 'Abrir',
  restart: 'Reiniciar',
  stop: 'Parar',
  restarting: 'Reiniciando…',
  stopping: 'Parando…',
  'error.unavailable': 'Falha na leitura: {message}',
  'action.failed': 'Ação falhou: {message}',
  start: 'Iniciar',
  starting: 'Iniciando…',
  remove: 'Remover',
  removing: 'Removendo…',
  more: 'Mais ações',
  removeConfirm: 'Remover o registro de "{name}"?',
} satisfies Record<UiServicesKey, string>
