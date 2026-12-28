import { useEffect, useRef, useState } from 'react'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'

export const vosOpsEn = {
  title: 'VOS operations', description: 'A VOS system administrator can open a 15-minute read-only session. Every restart or cleanup needs separate confirmation.',
  authorize: 'Authorize diagnostics', refresh: 'Refresh inventory', busy: 'Working…',
  applications: 'Installed applications', containers: 'VOS application containers', ports: 'Published Docker ports',
  images: 'Unused untagged images', none: 'None found', logs: 'Read recent logs',
  restart: 'Restart application', stopContainer: 'Stop old container', removeContainer: 'Remove old container', removeImage: 'Remove image',
  confirm: 'Confirm this operation', cancel: 'Cancel', confirmation: 'Check the exact target below. This confirmation expires in 60 seconds.',
  accepted: 'Operation accepted. Refresh the inventory to check progress.',
  pending: 'Awaiting your confirmation. The operation has not run.',
  targetChanged: 'The target changed or is no longer eligible. Refresh inventory and request a new proposal.',
  confirmationUnavailable: 'This confirmation expired or was already used. Check the current state before requesting another.',
  failed: 'The request failed. Refresh the inventory or authorize again if the session expired.',
  forbidden: 'VOS system administrator permission and an active diagnostics grant are required.',
  cleanup: 'Container cleanup deletes its writable layer and keeps volumes. Image cleanup accepts images with no container references, including tagged images.',
  imageDeleteConflict: 'Docker refused to remove this image. Check for multiple tags, dependent images or a new container reference.',
  port: 'Filter by host port', closeLogs: 'Close logs', status: 'View status',
  hostManagement: 'Application containers',
  hostEnable: 'Enable application container management',
  hostDisable: 'Turn off application container management',
  hostDescription: 'For this conversation, the Agent can list VOS application containers and read their logs. Database, model and unrelated host containers stay hidden. Container changes require your confirmation. Access expires in 30 minutes.',
  hostStart: 'Start application container', hostStop: 'Stop application container',
  hostRestart: 'Restart application container', hostRemove: 'Remove application container',
  proposalTitle: 'VOS repair confirmation',
  targetList: 'Targets', removed: 'Removed', removalFailed: 'Removal failed',
  targetIdLabel: 'ID', targetName: 'Container', targetImage: 'Image', targetVersion: 'Version',

  schedulerManage: 'Manage compute nodes in V-Scheduler',
  imageStudioManage: 'Deploy backends and prepare models in Image Studio',
  nodes: 'Machines', targetNode: 'Target machine', nodeLocal: 'This machine',
  nodeStatus: 'Status', nodeHealth: 'Health', nodeObserved: 'Observed', nodeFresh: 'Fresh',
  nodeStale: 'Stale', nodeDraining: 'Draining', nodeApps: 'Applications on this machine',
  nodeHardwareOnly: 'This machine reports hardware only; its applications are not collected.',
  nodeRemoteOnly: 'Other machines expose health and their installed applications. Container work stays on this machine.',
  nodesNone: 'V-Scheduler returned no machines; showing this machine.',
  backends: 'Application backends', backendState: 'State', backendEndpoint: 'Endpoint',
  backendError: 'Last error', backendNone: 'V-Scheduler reports no application backends.',
  backendUnavailable: 'V-Scheduler is not reachable; backend states are unknown.',
  backendStart: 'Start backend', backendStop: 'Stop backend',
  backendContainer: 'Container', backendProbe: 'Probe', backendDiagnose: 'Diagnose this backend',
  closeFacts: 'Close details',
  backendTruncated: 'The register answered its newest 200 records; older instances may be missing.',
  nodeStaleData: 'V-Scheduler is unreachable. Showing the last machine list it answered.',
  nodeObservationOnly: 'Observation only',
  nodeDiagnose: 'Diagnose machine', nodeFindings: 'Findings', nodeInstanceStates: 'Instances by state',
  nodeRescan: 'Refresh hardware profile', nodeDrain: 'Drain machine', nodeUndrain: 'Resume scheduling',
  nodeRevoke: 'Revoke machine',
  schedulerForbidden: 'V-Scheduler does not accept this account as its administrator.',
  schedulerFailed: 'V-Scheduler refused the request.',

  issues: 'Problems', issuesNone: 'Nothing needs attention right now.',
  issueErrors: 'Errors', issueWarnings: 'Warnings',
  issuesDegraded: 'Some registers could not be read; they are listed above.',
  deployments: 'Inference deployments', deploymentHealth: 'Health', deploymentModel: 'Served model',
  deploymentNode: 'Machine', deploymentRouter: 'Router',
  deploymentNone: 'ModelInfer returned no inference deployments.',
  deploymentUnavailable: 'Inference deployments cannot be read right now.',
  deploymentStart: 'Start deployment', deploymentStop: 'Stop deployment',

  skip: 'Skip', close: 'End diagnostics', tagged: 'Tagged images with no container references',
} satisfies Record<string, string>

export type VosOpsKey = keyof typeof vosOpsEn

export const vosOpsZh = {
  title: 'VOS 运维', description: 'VOS 系统管理员可开启 15 分钟的只读诊断。每次重启或清理都需单独确认。',
  authorize: '授权诊断', refresh: '刷新清单', busy: '正在处理…',
  applications: '已安装应用', containers: 'VOS 应用容器', ports: 'Docker 发布端口',
  images: '无标签且未使用的镜像', none: '未发现', logs: '查看近期日志',
  restart: '重启应用', stopContainer: '停止旧版容器', removeContainer: '删除未运行的旧版容器', removeImage: '删除镜像',
  confirm: '确认执行', cancel: '取消', confirmation: '请核对下面的具体对象。此次确认 60 秒后失效。',
  accepted: '操作已受理。刷新清单查看进度。',
  pending: '等待你确认。操作尚未执行。',
  targetChanged: '目标已变化或不再符合条件。请刷新清单并重新发起提议。',
  confirmationUnavailable: '这次确认已过期或已使用。请先检查当前状态，再发起新提议。',
  failed: '请求失败。请刷新清单；若授权已过期，请重新授权。',
  forbidden: '需要 VOS 系统管理员权限和有效的诊断授权。',
  cleanup: '删除容器会删除其可写层并保留卷。可清理未被任何容器引用的镜像，包括带标签的镜像。',
  imageDeleteConflict: 'Docker 拒绝删除此镜像。请检查镜像是否有多个标签、依赖镜像或新增的容器引用。',
  port: '按宿主机端口筛选', closeLogs: '关闭日志', status: '查看状态',
  hostManagement: '应用容器管理',
  hostEnable: '开启应用容器管理',
  hostDisable: '关闭应用容器管理',
  hostDescription: '开启后，本会话的 Agent 可查看 VOS 应用栈的容器和日志，不含数据库、模型和宿主机上的其他容器。修改容器需由你确认，授权 30 分钟后到期。',
  hostStart: '启动应用容器', hostStop: '停止应用容器',
  hostRestart: '重启应用容器', hostRemove: '删除应用容器',
  proposalTitle: '确认 VOS 修复',
  targetList: '操作目标', removed: '已删除', removalFailed: '删除失败',
  targetIdLabel: '标识符', targetName: '容器', targetImage: '镜像', targetVersion: '版本',

  schedulerManage: '在 V-Scheduler 管理算力节点',
  imageStudioManage: '在 Image Studio 部署后端与准备模型',
  nodes: '机器', targetNode: '目标机器', nodeLocal: '本机',
  nodeStatus: '状态', nodeHealth: '健康', nodeObserved: '采集于', nodeFresh: '新鲜',
  nodeStale: '已过期', nodeDraining: '排空中', nodeApps: '该机器上的应用',
  nodeHardwareOnly: '该机器只采集硬件信息，没有应用清单。',
  nodeRemoteOnly: '其它机器只提供健康状态与已安装应用。容器相关操作仍在本机进行。',
  nodesNone: 'V-Scheduler 未返回任何机器，当前显示本机。',
  backends: '应用后端', backendState: '状态', backendEndpoint: '接入地址',
  backendError: '最近错误', backendNone: 'V-Scheduler 未登记任何应用后端。',
  backendUnavailable: 'V-Scheduler 不可达，后端状态未知。',
  backendStart: '启动后端', backendStop: '停止后端',
  backendContainer: '容器', backendProbe: '探活', backendDiagnose: '诊断该后端',
  closeFacts: '关闭详情',
  backendTruncated: '台账只返回最新的 200 条，更早的实例可能缺失。',
  nodeStaleData: 'V-Scheduler 暂不可达，显示上次成功返回的机器清单。',
  nodeObservationOnly: '仅观察',
  nodeDiagnose: '诊断该机器', nodeFindings: '诊断结论', nodeInstanceStates: '实例状态分布',
  nodeRescan: '刷新硬件 Profile', nodeDrain: '排空该机器', nodeUndrain: '恢复调度',
  nodeRevoke: '撤销该机器',
  schedulerForbidden: 'V-Scheduler 不认可当前账号为管理员。',
  schedulerFailed: 'V-Scheduler 拒绝了该请求。',

  issues: '问题', issuesNone: '当前没有需要处理的问题。',
  issueErrors: '错误', issueWarnings: '警告',
  issuesDegraded: '有部分台账读不到，已在上方列出。',
  deployments: '推理部署', deploymentHealth: '健康', deploymentModel: '服务模型',
  deploymentNode: '所在机器', deploymentRouter: '路由登记',
  deploymentNone: 'ModelInfer 未返回任何推理部署。',
  deploymentUnavailable: '推理部署当前读不到。',
  deploymentStart: '启动部署', deploymentStop: '停止部署',

  skip: '跳过', close: '结束诊断', tagged: '没有容器引用的带标签镜像',
} satisfies Record<VosOpsKey, string>

export const vosOpsJa = {
  title: 'VOS 運用', description: 'VOS システム管理者は 15 分間の読み取り専用セッションを開始できます。再起動やクリーンアップにはそれぞれ個別の確認が必要です。',
  authorize: '診断を許可', refresh: 'インベントリを更新', busy: '処理中…',
  applications: 'インストール済みアプリケーション', containers: 'VOS アプリケーションコンテナ', ports: '公開中の Docker ポート',
  images: '未使用のタグなしイメージ', none: '見つかりません', logs: '最近のログを表示',
  restart: 'アプリケーションを再起動', stopContainer: '古いコンテナを停止', removeContainer: '古いコンテナを削除', removeImage: 'イメージを削除',
  confirm: 'この操作を確認', cancel: 'キャンセル', confirmation: '下の対象を正確に確認してください。この確認は 60 秒で失効します。',
  accepted: '操作が受理されました。インベントリを更新して進捗を確認してください。',
  pending: '確認待ちです。操作はまだ実行されていません。',
  targetChanged: '対象が変更されたか、対象外になりました。インベントリを更新して新しい提案をしてください。',
  confirmationUnavailable: 'この確認は失効するか、すでに使用されました。別の提案をする前に現在の状態を確認してください。',
  failed: 'リクエストが失敗しました。インベントリを更新するか、セッションが失効している場合は再度許可してください。',
  forbidden: 'VOS システム管理者権限と有効な診断許可が必要です。',
  cleanup: 'コンテナのクリーンアップは書き込み可能なレイヤーを削除し、ボリュームは保持します。イメージのクリーンアップはコンテナから参照されていないイメージを対象とし、タグ付きイメージも含みます。',
  imageDeleteConflict: 'Docker がこのイメージの削除を拒否しました。複数のタグ、依存するイメージ、または新しいコンテナからの参照がないか確認してください。',
  port: 'ホストポートで絞り込み', closeLogs: 'ログを閉じる', status: 'ステータスを表示',
  hostManagement: 'アプリケーションコンテナ',
  hostEnable: 'アプリケーションコンテナ管理を有効にする',
  hostDisable: 'アプリケーションコンテナ管理をオフにする',
  hostDescription: 'この会話では、Agent が VOS アプリケーションコンテナの一覧とログを表示できます。データベース、モデル、および無関係なホストコンテナは非表示のままです。コンテナの変更にはあなたの確認が必要です。アクセスは 30 分で失効します。',
  hostStart: 'アプリケーションコンテナを開始', hostStop: 'アプリケーションコンテナを停止',
  hostRestart: 'アプリケーションコンテナを再起動', hostRemove: 'アプリケーションコンテナを削除',
  proposalTitle: 'VOS 修復の確認',
  targetList: '対象', removed: '削除済み', removalFailed: '削除失敗',
  targetIdLabel: 'ID', targetName: 'コンテナ', targetImage: 'イメージ', targetVersion: 'バージョン',

  schedulerManage: 'V-Scheduler でコンピュートノードを管理',
  imageStudioManage: 'Image Studio でバックエンドをデプロイしモデルを準備',
  nodes: 'マシン', targetNode: '対象マシン', nodeLocal: 'このマシン',
  nodeStatus: 'ステータス', nodeHealth: '正常性', nodeObserved: '観測日時', nodeFresh: '最新',
  nodeStale: '古い', nodeDraining: 'ドレイン中', nodeApps: 'このマシン上のアプリケーション',
  nodeHardwareOnly: 'このマシンはハードウェア情報のみを報告します。アプリケーションは収集されていません。',
  nodeRemoteOnly: '他のマシンは正常性とインストール済みアプリケーションを提供します。コンテナ操作はこのマシンで行われます。',
  nodesNone: 'V-Scheduler がマシンを返さなかったため、このマシンを表示しています。',
  backends: 'アプリケーションバックエンド', backendState: '状態', backendEndpoint: 'エンドポイント',
  backendError: '直前のエラー', backendNone: 'V-Scheduler はアプリケーションバックエンドを報告していません。',
  backendUnavailable: 'V-Scheduler に到達できません。バックエンドの状態は不明です。',
  backendStart: 'バックエンドを開始', backendStop: 'バックエンドを停止',
  backendContainer: 'コンテナ', backendProbe: 'プローブ', backendDiagnose: 'このバックエンドを診断',
  closeFacts: '詳細を閉じる',
  backendTruncated: 'レジストリは最新の 200 件を返しました。古いインスタンスが欠落している可能性があります。',
  nodeStaleData: 'V-Scheduler に到達できません。最後に応答したマシン一覧を表示しています。',
  nodeObservationOnly: '観測のみ',
  nodeDiagnose: 'マシンを診断', nodeFindings: '検出結果', nodeInstanceStates: '状態別インスタンス',
  nodeRescan: 'ハードウェアプロファイルを更新', nodeDrain: 'マシンをドレイン', nodeUndrain: 'スケジューリングを再開',
  nodeRevoke: 'マシンを取り消す',
  schedulerForbidden: 'V-Scheduler はこのアカウントを管理者として受け付けていません。',
  schedulerFailed: 'V-Scheduler がリクエストを拒否しました。',

  issues: '問題', issuesNone: '現在、対応が必要な問題はありません。',
  issueErrors: 'エラー', issueWarnings: '警告',
  issuesDegraded: '一部のレジストリを読み取れませんでした。上に一覧があります。',
  deployments: '推論デプロイ', deploymentHealth: '正常性', deploymentModel: '提供中のモデル',
  deploymentNode: 'マシン', deploymentRouter: 'ルーター',
  deploymentNone: 'ModelInfer が推論デプロイを返しませんでした。',
  deploymentUnavailable: '現在、推論デプロイを読み取れません。',
  deploymentStart: 'デプロイを開始', deploymentStop: 'デプロイを停止',

  skip: 'スキップ', close: '診断を終了', tagged: 'コンテナから参照されていないタグ付きイメージ',
} satisfies Record<VosOpsKey, string>

export const vosOpsEs = {
  title: 'Operaciones de VOS', description: 'Un administrador del sistema VOS puede abrir una sesión de solo lectura de 15 minutos. Cada reinicio o limpieza requiere una confirmación independiente.',
  authorize: 'Autorizar diagnósticos', refresh: 'Actualizar inventario', busy: 'Trabajando…',
  applications: 'Aplicaciones instaladas', containers: 'Contenedores de aplicaciones VOS', ports: 'Puertos Docker publicados',
  images: 'Imágenes sin etiquetar y sin uso', none: 'No se encontró nada', logs: 'Ver registros recientes',
  restart: 'Reiniciar aplicación', stopContainer: 'Detener contenedor antiguo', removeContainer: 'Eliminar contenedor antiguo', removeImage: 'Eliminar imagen',
  confirm: 'Confirmar esta operación', cancel: 'Cancelar', confirmation: 'Comprueba el destino exacto mostrado abajo. Esta confirmación caduca en 60 segundos.',
  accepted: 'Operación aceptada. Actualiza el inventario para comprobar el progreso.',
  pending: 'Esperando tu confirmación. La operación aún no se ha ejecutado.',
  targetChanged: 'El destino cambió o ya no es válido. Actualiza el inventario y solicita una nueva propuesta.',
  confirmationUnavailable: 'Esta confirmación ha caducado o ya se utilizó. Comprueba el estado actual antes de solicitar otra.',
  failed: 'La solicitud falló. Actualiza el inventario o autoriza de nuevo si la sesión ha caducado.',
  forbidden: 'Se requieren permisos de administrador del sistema VOS y una autorización de diagnóstico activa.',
  cleanup: 'La limpieza de contenedores elimina su capa grabable y conserva los volúmenes. La limpieza de imágenes acepta imágenes sin referencias de contenedor, incluidas las etiquetadas.',
  imageDeleteConflict: 'Docker se negó a eliminar esta imagen. Comprueba si tiene varias etiquetas, imágenes dependientes o una referencia de contenedor nueva.',
  port: 'Filtrar por puerto de host', closeLogs: 'Cerrar registros', status: 'Ver estado',
  hostManagement: 'Contenedores de aplicaciones',
  hostEnable: 'Habilitar la gestión de contenedores de aplicaciones',
  hostDisable: 'Desactivar la gestión de contenedores de aplicaciones',
  hostDescription: 'Para esta conversación, el Agent puede listar los contenedores de aplicaciones VOS y leer sus registros. Las bases de datos, los modelos y los contenedores de host no relacionados permanecen ocultos. Los cambios en contenedores requieren tu confirmación. El acceso caduca en 30 minutos.',
  hostStart: 'Iniciar contenedor de aplicación', hostStop: 'Detener contenedor de aplicación',
  hostRestart: 'Reiniciar contenedor de aplicación', hostRemove: 'Eliminar contenedor de aplicación',
  proposalTitle: 'Confirmación de reparación de VOS',
  targetList: 'Destinos', removed: 'Eliminado', removalFailed: 'Error al eliminar',
  targetIdLabel: 'ID', targetName: 'Contenedor', targetImage: 'Imagen', targetVersion: 'Versión',

  schedulerManage: 'Gestionar nodos de cómputo en V-Scheduler',
  imageStudioManage: 'Desplegar backends y preparar modelos en Image Studio',
  nodes: 'Máquinas', targetNode: 'Máquina de destino', nodeLocal: 'Esta máquina',
  nodeStatus: 'Estado', nodeHealth: 'Salud', nodeObserved: 'Observado', nodeFresh: 'Reciente',
  nodeStale: 'Obsoleto', nodeDraining: 'Drenando', nodeApps: 'Aplicaciones en esta máquina',
  nodeHardwareOnly: 'Esta máquina solo informa del hardware; no se recopilan sus aplicaciones.',
  nodeRemoteOnly: 'Las demás máquinas muestran su estado de salud y las aplicaciones instaladas. El trabajo con contenedores se realiza en esta máquina.',
  nodesNone: 'V-Scheduler no devolvió máquinas; se muestra esta máquina.',
  backends: 'Backends de aplicación', backendState: 'Estado', backendEndpoint: 'Endpoint',
  backendError: 'Último error', backendNone: 'V-Scheduler no informa de backends de aplicación.',
  backendUnavailable: 'No se puede acceder a V-Scheduler; se desconoce el estado de los backends.',
  backendStart: 'Iniciar backend', backendStop: 'Detener backend',
  backendContainer: 'Contenedor', backendProbe: 'Sonda', backendDiagnose: 'Diagnosticar este backend',
  closeFacts: 'Cerrar detalles',
  backendTruncated: 'El registro devolvió sus 200 registros más recientes; es posible que falten instancias anteriores.',
  nodeStaleData: 'V-Scheduler no está disponible. Se muestra la última lista de máquinas que devolvió.',
  nodeObservationOnly: 'Solo observación',
  nodeDiagnose: 'Diagnosticar máquina', nodeFindings: 'Hallazgos', nodeInstanceStates: 'Instancias por estado',
  nodeRescan: 'Actualizar perfil de hardware', nodeDrain: 'Drenar máquina', nodeUndrain: 'Reanudar programación',
  nodeRevoke: 'Revocar máquina',
  schedulerForbidden: 'V-Scheduler no acepta esta cuenta como administrador.',
  schedulerFailed: 'V-Scheduler rechazó la solicitud.',

  issues: 'Problemas', issuesNone: 'No hay nada que requiera atención ahora mismo.',
  issueErrors: 'Errores', issueWarnings: 'Advertencias',
  issuesDegraded: 'No se pudieron leer algunos registros; se enumeran arriba.',
  deployments: 'Despliegues de inferencia', deploymentHealth: 'Salud', deploymentModel: 'Modelo servido',
  deploymentNode: 'Máquina', deploymentRouter: 'Router',
  deploymentNone: 'ModelInfer no devolvió despliegues de inferencia.',
  deploymentUnavailable: 'No se pueden leer los despliegues de inferencia en este momento.',
  deploymentStart: 'Iniciar despliegue', deploymentStop: 'Detener despliegue',

  skip: 'Omitir', close: 'Finalizar diagnóstico', tagged: 'Imágenes etiquetadas sin referencias de contenedor',
} satisfies Record<VosOpsKey, string>

export const vosOpsFr = {
  title: 'Opérations VOS', description: 'Un administrateur système VOS peut ouvrir une session en lecture seule de 15 minutes. Chaque redémarrage ou nettoyage nécessite une confirmation distincte.',
  authorize: 'Autoriser le diagnostic', refresh: 'Actualiser l\'inventaire', busy: 'Traitement en cours…',
  applications: 'Applications installées', containers: 'Conteneurs d\'applications VOS', ports: 'Ports Docker publiés',
  images: 'Images non taguées et inutilisées', none: 'Aucun résultat', logs: 'Lire les journaux récents',
  restart: 'Redémarrer l\'application', stopContainer: 'Arrêter l\'ancien conteneur', removeContainer: 'Supprimer l\'ancien conteneur', removeImage: 'Supprimer l\'image',
  confirm: 'Confirmer cette opération', cancel: 'Annuler', confirmation: 'Vérifiez la cible exacte ci-dessous. Cette confirmation expire dans 60 secondes.',
  accepted: 'Opération acceptée. Actualisez l\'inventaire pour vérifier la progression.',
  pending: 'En attente de votre confirmation. L\'opération n\'a pas encore été exécutée.',
  targetChanged: 'La cible a changé ou n\'est plus éligible. Actualisez l\'inventaire et demandez une nouvelle proposition.',
  confirmationUnavailable: 'Cette confirmation a expiré ou a déjà été utilisée. Vérifiez l\'état actuel avant d\'en demander une autre.',
  failed: 'La requête a échoué. Actualisez l\'inventaire ou autorisez à nouveau si la session a expiré.',
  forbidden: 'Les droits d\'administrateur système VOS et une autorisation de diagnostic active sont requis.',
  cleanup: 'Le nettoyage des conteneurs supprime leur couche inscriptible et conserve les volumes. Le nettoyage des images accepte les images sans référence de conteneur, y compris les images taguées.',
  imageDeleteConflict: 'Docker a refusé de supprimer cette image. Vérifiez les tags multiples, les images dépendantes ou une nouvelle référence de conteneur.',
  port: 'Filtrer par port hôte', closeLogs: 'Fermer les journaux', status: 'Voir l\'état',
  hostManagement: 'Conteneurs d\'applications',
  hostEnable: 'Activer la gestion des conteneurs d\'applications',
  hostDisable: 'Désactiver la gestion des conteneurs d\'applications',
  hostDescription: 'Pour cette conversation, l\'Agent peut lister les conteneurs d\'applications VOS et lire leurs journaux. Les bases de données, les modèles et les conteneurs d\'hôte sans rapport restent masqués. Les modifications de conteneurs nécessitent votre confirmation. L\'accès expire dans 30 minutes.',
  hostStart: 'Démarrer le conteneur d\'application', hostStop: 'Arrêter le conteneur d\'application',
  hostRestart: 'Redémarrer le conteneur d\'application', hostRemove: 'Supprimer le conteneur d\'application',
  proposalTitle: 'Confirmation de réparation VOS',
  targetList: 'Cibles', removed: 'Supprimé', removalFailed: 'Échec de la suppression',
  targetIdLabel: 'ID', targetName: 'Conteneur', targetImage: 'Image', targetVersion: 'Version',

  schedulerManage: 'Gérer les nœuds de calcul dans V-Scheduler',
  imageStudioManage: 'Déployer les backends et préparer les modèles dans Image Studio',
  nodes: 'Machines', targetNode: 'Machine cible', nodeLocal: 'Cette machine',
  nodeStatus: 'État', nodeHealth: 'Santé', nodeObserved: 'Observé', nodeFresh: 'Récent',
  nodeStale: 'Obsolète', nodeDraining: 'Vidage en cours', nodeApps: 'Applications sur cette machine',
  nodeHardwareOnly: 'Cette machine ne signale que le matériel ; ses applications ne sont pas collectées.',
  nodeRemoteOnly: 'Les autres machines exposent leur état de santé et leurs applications installées. Les opérations sur les conteneurs restent sur cette machine.',
  nodesNone: 'V-Scheduler n\'a renvoyé aucune machine ; affichage de cette machine.',
  backends: 'Backends d\'application', backendState: 'État', backendEndpoint: 'Endpoint',
  backendError: 'Dernière erreur', backendNone: 'V-Scheduler ne signale aucun backend d\'application.',
  backendUnavailable: 'V-Scheduler est inaccessible ; l\'état des backends est inconnu.',
  backendStart: 'Démarrer le backend', backendStop: 'Arrêter le backend',
  backendContainer: 'Conteneur', backendProbe: 'Sonde', backendDiagnose: 'Diagnostiquer ce backend',
  closeFacts: 'Fermer les détails',
  backendTruncated: 'Le registre a renvoyé ses 200 enregistrements les plus récents ; les instances plus anciennes peuvent être absentes.',
  nodeStaleData: 'V-Scheduler est injoignable. Affichage de la dernière liste de machines renvoyée.',
  nodeObservationOnly: 'Observation seule',
  nodeDiagnose: 'Diagnostiquer la machine', nodeFindings: 'Résultats', nodeInstanceStates: 'Instances par état',
  nodeRescan: 'Actualiser le profil matériel', nodeDrain: 'Vider la machine', nodeUndrain: 'Reprendre l\'ordonnancement',
  nodeRevoke: 'Révoquer la machine',
  schedulerForbidden: 'V-Scheduler n\'accepte pas ce compte comme administrateur.',
  schedulerFailed: 'V-Scheduler a refusé la requête.',

  issues: 'Problèmes', issuesNone: 'Rien ne nécessite votre attention pour le moment.',
  issueErrors: 'Erreurs', issueWarnings: 'Avertissements',
  issuesDegraded: 'Certains registres n\'ont pas pu être lus ; ils sont listés ci-dessus.',
  deployments: 'Déploiements d\'inférence', deploymentHealth: 'Santé', deploymentModel: 'Modèle servi',
  deploymentNode: 'Machine', deploymentRouter: 'Router',
  deploymentNone: 'ModelInfer n\'a renvoyé aucun déploiement d\'inférence.',
  deploymentUnavailable: 'Les déploiements d\'inférence sont illisibles pour le moment.',
  deploymentStart: 'Démarrer le déploiement', deploymentStop: 'Arrêter le déploiement',

  skip: 'Ignorer', close: 'Terminer le diagnostic', tagged: 'Images taguées sans référence de conteneur',
} satisfies Record<VosOpsKey, string>

export const vosOpsDe = {
  title: 'VOS-Betrieb', description: 'Ein VOS-Systemadministrator kann eine 15-minütige schreibgeschützte Sitzung öffnen. Jeder Neustart oder jede Bereinigung erfordert eine eigene Bestätigung.',
  authorize: 'Diagnose autorisieren', refresh: 'Bestand aktualisieren', busy: 'Arbeite…',
  applications: 'Installierte Anwendungen', containers: 'VOS-Anwendungscontainer', ports: 'Veröffentlichte Docker-Ports',
  images: 'Unbenutzte, ungetaggte Images', none: 'Nichts gefunden', logs: 'Aktuelle Protokolle anzeigen',
  restart: 'Anwendung neu starten', stopContainer: 'Alten Container stoppen', removeContainer: 'Alten Container entfernen', removeImage: 'Image entfernen',
  confirm: 'Diesen Vorgang bestätigen', cancel: 'Abbrechen', confirmation: 'Prüfen Sie das genaue Ziel unten. Diese Bestätigung läuft in 60 Sekunden ab.',
  accepted: 'Vorgang angenommen. Aktualisieren Sie den Bestand, um den Fortschritt zu prüfen.',
  pending: 'Warte auf Ihre Bestätigung. Der Vorgang wurde noch nicht ausgeführt.',
  targetChanged: 'Das Ziel hat sich geändert oder ist nicht mehr zulässig. Aktualisieren Sie den Bestand und fordern Sie einen neuen Vorschlag an.',
  confirmationUnavailable: 'Diese Bestätigung ist abgelaufen oder wurde bereits verwendet. Prüfen Sie den aktuellen Zustand, bevor Sie eine neue anfordern.',
  failed: 'Die Anfrage ist fehlgeschlagen. Aktualisieren Sie den Bestand oder autorisieren Sie erneut, wenn die Sitzung abgelaufen ist.',
  forbidden: 'VOS-Systemadministratorberechtigung und eine aktive Diagnoseberechtigung sind erforderlich.',
  cleanup: 'Die Container-Bereinigung entfernt die beschreibbare Schicht und behält Volumes bei. Die Image-Bereinigung akzeptiert Images ohne Container-Referenzen, einschließlich getaggter Images.',
  imageDeleteConflict: 'Docker hat das Entfernen dieses Images verweigert. Prüfen Sie mehrere Tags, abhängige Images oder eine neue Container-Referenz.',
  port: 'Nach Host-Port filtern', closeLogs: 'Protokolle schließen', status: 'Status anzeigen',
  hostManagement: 'Anwendungscontainer',
  hostEnable: 'Verwaltung von Anwendungscontainern aktivieren',
  hostDisable: 'Verwaltung von Anwendungscontainern deaktivieren',
  hostDescription: 'Für dieses Gespräch kann der Agent VOS-Anwendungscontainer auflisten und ihre Protokolle lesen. Datenbanken, Modelle und nicht zugehörige Host-Container bleiben verborgen. Container-Änderungen erfordern Ihre Bestätigung. Der Zugang läuft in 30 Minuten ab.',
  hostStart: 'Anwendungscontainer starten', hostStop: 'Anwendungscontainer stoppen',
  hostRestart: 'Anwendungscontainer neu starten', hostRemove: 'Anwendungscontainer entfernen',
  proposalTitle: 'VOS-Reparatur bestätigen',
  targetList: 'Ziele', removed: 'Entfernt', removalFailed: 'Entfernung fehlgeschlagen',
  targetIdLabel: 'ID', targetName: 'Container', targetImage: 'Image', targetVersion: 'Version',

  schedulerManage: 'Compute-Knoten in V-Scheduler verwalten',
  imageStudioManage: 'Backends bereitstellen und Modelle in Image Studio vorbereiten',
  nodes: 'Maschinen', targetNode: 'Zielmaschine', nodeLocal: 'Diese Maschine',
  nodeStatus: 'Status', nodeHealth: 'Zustand', nodeObserved: 'Beobachtet', nodeFresh: 'Aktuell',
  nodeStale: 'Veraltet', nodeDraining: 'Wird entleert', nodeApps: 'Anwendungen auf dieser Maschine',
  nodeHardwareOnly: 'Diese Maschine meldet nur Hardware; ihre Anwendungen werden nicht erfasst.',
  nodeRemoteOnly: 'Andere Maschinen melden Zustand und installierte Anwendungen. Container-Arbeiten bleiben auf dieser Maschine.',
  nodesNone: 'V-Scheduler hat keine Maschinen zurückgegeben; diese Maschine wird angezeigt.',
  backends: 'Anwendungs-Backends', backendState: 'Zustand', backendEndpoint: 'Endpunkt',
  backendError: 'Letzter Fehler', backendNone: 'V-Scheduler meldet keine Anwendungs-Backends.',
  backendUnavailable: 'V-Scheduler ist nicht erreichbar; der Backend-Zustand ist unbekannt.',
  backendStart: 'Backend starten', backendStop: 'Backend stoppen',
  backendContainer: 'Container', backendProbe: 'Sonde', backendDiagnose: 'Dieses Backend diagnostizieren',
  closeFacts: 'Details schließen',
  backendTruncated: 'Die Registrierung hat die 200 neuesten Einträge geliefert; ältere Instanzen fehlen möglicherweise.',
  nodeStaleData: 'V-Scheduler ist nicht erreichbar. Die zuletzt gelieferte Maschinenliste wird angezeigt.',
  nodeObservationOnly: 'Nur Beobachtung',
  nodeDiagnose: 'Maschine diagnostizieren', nodeFindings: 'Befunde', nodeInstanceStates: 'Instanzen nach Zustand',
  nodeRescan: 'Hardware-Profil aktualisieren', nodeDrain: 'Maschine entleeren', nodeUndrain: 'Planung fortsetzen',
  nodeRevoke: 'Maschine entziehen',
  schedulerForbidden: 'V-Scheduler akzeptiert dieses Konto nicht als Administrator.',
  schedulerFailed: 'V-Scheduler hat die Anfrage abgelehnt.',

  issues: 'Probleme', issuesNone: 'Derzeit ist nichts zu beachten.',
  issueErrors: 'Fehler', issueWarnings: 'Warnungen',
  issuesDegraded: 'Einige Registrierungen konnten nicht gelesen werden; sie sind oben aufgeführt.',
  deployments: 'Inferenz-Deployments', deploymentHealth: 'Zustand', deploymentModel: 'Bereitgestelltes Modell',
  deploymentNode: 'Maschine', deploymentRouter: 'Router',
  deploymentNone: 'ModelInfer hat keine Inferenz-Deployments zurückgegeben.',
  deploymentUnavailable: 'Inferenz-Deployments können derzeit nicht gelesen werden.',
  deploymentStart: 'Deployment starten', deploymentStop: 'Deployment stoppen',

  skip: 'Überspringen', close: 'Diagnose beenden', tagged: 'Getaggte Images ohne Container-Referenzen',
} satisfies Record<VosOpsKey, string>

export const vosOpsRu = {
  title: 'Операции VOS', description: 'Администратор системы VOS может открыть сеанс только для чтения на 15 минут. Каждый перезапуск или очистка требуют отдельного подтверждения.',
  authorize: 'Разрешить диагностику', refresh: 'Обновить инвентарь', busy: 'Работаю…',
  applications: 'Установленные приложения', containers: 'Контейнеры приложений VOS', ports: 'Опубликованные порты Docker',
  images: 'Неиспользуемые образы без тегов', none: 'Ничего не найдено', logs: 'Просмотреть последние журналы',
  restart: 'Перезапустить приложение', stopContainer: 'Остановить старый контейнер', removeContainer: 'Удалить старый контейнер', removeImage: 'Удалить образ',
  confirm: 'Подтвердить эту операцию', cancel: 'Отмена', confirmation: 'Проверьте точную цель ниже. Это подтверждение истекает через 60 секунд.',
  accepted: 'Операция принята. Обновите инвентарь, чтобы проверить ход выполнения.',
  pending: 'Ожидание вашего подтверждения. Операция ещё не выполнена.',
  targetChanged: 'Цель изменилась или больше не подходит. Обновите инвентарь и запросите новое предложение.',
  confirmationUnavailable: 'Это подтверждение истекло или уже было использовано. Проверьте текущее состояние, прежде чем запрашивать новое.',
  failed: 'Запрос не удался. Обновите инвентарь или повторите авторизацию, если сеанс истёк.',
  forbidden: 'Требуются права администратора системы VOS и действующее разрешение на диагностику.',
  cleanup: 'Очистка контейнера удаляет его доступный для записи слой и сохраняет тома. Очистка образов принимает образы без ссылок из контейнеров, включая образы с тегами.',
  imageDeleteConflict: 'Docker отказался удалить этот образ. Проверьте несколько тегов, зависимые образы или новую ссылку из контейнера.',
  port: 'Фильтр по порту хоста', closeLogs: 'Закрыть журналы', status: 'Просмотреть состояние',
  hostManagement: 'Контейнеры приложений',
  hostEnable: 'Включить управление контейнерами приложений',
  hostDisable: 'Отключить управление контейнерами приложений',
  hostDescription: 'В этом разговоре Agent может перечислять контейнеры приложений VOS и читать их журналы. Базы данных, модели и несвязанные контейнеры хоста остаются скрытыми. Изменения контейнеров требуют вашего подтверждения. Доступ истекает через 30 минут.',
  hostStart: 'Запустить контейнер приложения', hostStop: 'Остановить контейнер приложения',
  hostRestart: 'Перезапустить контейнер приложения', hostRemove: 'Удалить контейнер приложения',
  proposalTitle: 'Подтверждение восстановления VOS',
  targetList: 'Цели', removed: 'Удалено', removalFailed: 'Ошибка удаления',
  targetIdLabel: 'ID', targetName: 'Контейнер', targetImage: 'Образ', targetVersion: 'Версия',

  schedulerManage: 'Управлять вычислительными узлами в V-Scheduler',
  imageStudioManage: 'Разворачивать бэкенды и подготавливать модели в Image Studio',
  nodes: 'Машины', targetNode: 'Целевая машина', nodeLocal: 'Эта машина',
  nodeStatus: 'Состояние', nodeHealth: 'Здоровье', nodeObserved: 'Наблюдалось', nodeFresh: 'Актуально',
  nodeStale: 'Устарело', nodeDraining: 'Опорожняется', nodeApps: 'Приложения на этой машине',
  nodeHardwareOnly: 'Эта машина сообщает только данные об оборудовании; её приложения не собираются.',
  nodeRemoteOnly: 'Другие машины сообщают состояние здоровья и установленные приложения. Работа с контейнерами остаётся на этой машине.',
  nodesNone: 'V-Scheduler не вернул машин; показана эта машина.',
  backends: 'Бэкенды приложений', backendState: 'Состояние', backendEndpoint: 'Конечная точка',
  backendError: 'Последняя ошибка', backendNone: 'V-Scheduler не сообщает о бэкендах приложений.',
  backendUnavailable: 'V-Scheduler недоступен; состояние бэкендов неизвестно.',
  backendStart: 'Запустить бэкенд', backendStop: 'Остановить бэкенд',
  backendContainer: 'Контейнер', backendProbe: 'Проверка', backendDiagnose: 'Диагностировать этот бэкенд',
  closeFacts: 'Закрыть подробности',
  backendTruncated: 'Реестр вернул 200 последних записей; более старые экземпляры могут отсутствовать.',
  nodeStaleData: 'V-Scheduler недоступен. Показан последний список машин, который он вернул.',
  nodeObservationOnly: 'Только наблюдение',
  nodeDiagnose: 'Диагностировать машину', nodeFindings: 'Результаты', nodeInstanceStates: 'Экземпляры по состояниям',
  nodeRescan: 'Обновить профиль оборудования', nodeDrain: 'Опорожнить машину', nodeUndrain: 'Возобновить планирование',
  nodeRevoke: 'Отозвать машину',
  schedulerForbidden: 'V-Scheduler не принимает эту учётную запись в качестве администратора.',
  schedulerFailed: 'V-Scheduler отклонил запрос.',

  issues: 'Проблемы', issuesNone: 'Сейчас ничего не требует внимания.',
  issueErrors: 'Ошибки', issueWarnings: 'Предупреждения',
  issuesDegraded: 'Некоторые реестры не удалось прочитать; они перечислены выше.',
  deployments: 'Развёртывания инференса', deploymentHealth: 'Здоровье', deploymentModel: 'Обслуживаемая модель',
  deploymentNode: 'Машина', deploymentRouter: 'Маршрутизатор',
  deploymentNone: 'ModelInfer не вернул развёртываний инференса.',
  deploymentUnavailable: 'Развёртывания инференса сейчас недоступны для чтения.',
  deploymentStart: 'Запустить развёртывание', deploymentStop: 'Остановить развёртывание',

  skip: 'Пропустить', close: 'Завершить диагностику', tagged: 'Образы с тегами без ссылок из контейнеров',
} satisfies Record<VosOpsKey, string>

export const vosOpsPt = {
  title: 'Operações do VOS', description: 'Um administrador do sistema VOS pode abrir uma sessão somente leitura de 15 minutos. Cada reinício ou limpeza precisa de confirmação separada.',
  authorize: 'Autorizar diagnóstico', refresh: 'Atualizar inventário', busy: 'Trabalhando…',
  applications: 'Aplicações instaladas', containers: 'Contêineres de aplicações VOS', ports: 'Portas Docker publicadas',
  images: 'Imagens sem tag e não utilizadas', none: 'Nada encontrado', logs: 'Ver logs recentes',
  restart: 'Reiniciar aplicação', stopContainer: 'Parar contêiner antigo', removeContainer: 'Remover contêiner antigo', removeImage: 'Remover imagem',
  confirm: 'Confirmar esta operação', cancel: 'Cancelar', confirmation: 'Verifique o destino exato abaixo. Esta confirmação expira em 60 segundos.',
  accepted: 'Operação aceita. Atualize o inventário para verificar o progresso.',
  pending: 'Aguardando sua confirmação. A operação ainda não foi executada.',
  targetChanged: 'O destino mudou ou não é mais elegível. Atualize o inventário e solicite uma nova proposta.',
  confirmationUnavailable: 'Esta confirmação expirou ou já foi usada. Verifique o estado atual antes de solicitar outra.',
  failed: 'A solicitação falhou. Atualize o inventário ou autorize novamente se a sessão expirou.',
  forbidden: 'São necessários permissão de administrador do sistema VOS e uma autorização de diagnóstico ativa.',
  cleanup: 'A limpeza de contêineres exclui sua camada gravável e preserva os volumes. A limpeza de imagens aceita imagens sem referências de contêiner, incluindo imagens com tag.',
  imageDeleteConflict: 'O Docker recusou remover esta imagem. Verifique múltiplas tags, imagens dependentes ou uma nova referência de contêiner.',
  port: 'Filtrar por porta do host', closeLogs: 'Fechar logs', status: 'Ver status',
  hostManagement: 'Contêineres de aplicações',
  hostEnable: 'Habilitar gerenciamento de contêineres de aplicações',
  hostDisable: 'Desativar gerenciamento de contêineres de aplicações',
  hostDescription: 'Para esta conversa, o Agent pode listar contêineres de aplicações VOS e ler seus logs. Bancos de dados, modelos e contêineres de host não relacionados permanecem ocultos. Alterações em contêineres exigem sua confirmação. O acesso expira em 30 minutos.',
  hostStart: 'Iniciar contêiner de aplicação', hostStop: 'Parar contêiner de aplicação',
  hostRestart: 'Reiniciar contêiner de aplicação', hostRemove: 'Remover contêiner de aplicação',
  proposalTitle: 'Confirmação de reparo do VOS',
  targetList: 'Destinos', removed: 'Removido', removalFailed: 'Falha na remoção',
  targetIdLabel: 'ID', targetName: 'Contêiner', targetImage: 'Imagem', targetVersion: 'Versão',

  schedulerManage: 'Gerenciar nós de computação no V-Scheduler',
  imageStudioManage: 'Implantar backends e preparar modelos no Image Studio',
  nodes: 'Máquinas', targetNode: 'Máquina de destino', nodeLocal: 'Esta máquina',
  nodeStatus: 'Status', nodeHealth: 'Saúde', nodeObserved: 'Observado', nodeFresh: 'Recente',
  nodeStale: 'Desatualizado', nodeDraining: 'Esvaziando', nodeApps: 'Aplicações nesta máquina',
  nodeHardwareOnly: 'Esta máquina informa apenas hardware; suas aplicações não são coletadas.',
  nodeRemoteOnly: 'Outras máquinas expõem saúde e aplicações instaladas. Trabalhos com contêineres permanecem nesta máquina.',
  nodesNone: 'O V-Scheduler não retornou máquinas; exibindo esta máquina.',
  backends: 'Backends de aplicações', backendState: 'Estado', backendEndpoint: 'Endpoint',
  backendError: 'Último erro', backendNone: 'O V-Scheduler não informa backends de aplicações.',
  backendUnavailable: 'O V-Scheduler está inacessível; os estados dos backends são desconhecidos.',
  backendStart: 'Iniciar backend', backendStop: 'Parar backend',
  backendContainer: 'Contêiner', backendProbe: 'Sonda', backendDiagnose: 'Diagnosticar este backend',
  closeFacts: 'Fechar detalhes',
  backendTruncated: 'O registro retornou seus 200 registros mais recentes; instâncias antigas podem estar ausentes.',
  nodeStaleData: 'O V-Scheduler está inacessível. Exibindo a última lista de máquinas que ele retornou.',
  nodeObservationOnly: 'Somente observação',
  nodeDiagnose: 'Diagnosticar máquina', nodeFindings: 'Constatações', nodeInstanceStates: 'Instâncias por estado',
  nodeRescan: 'Atualizar perfil de hardware', nodeDrain: 'Esvaziar máquina', nodeUndrain: 'Retomar agendamento',
  nodeRevoke: 'Revogar máquina',
  schedulerForbidden: 'O V-Scheduler não aceita esta conta como administrador.',
  schedulerFailed: 'O V-Scheduler recusou a solicitação.',

  issues: 'Problemas', issuesNone: 'Nada precisa de atenção no momento.',
  issueErrors: 'Erros', issueWarnings: 'Avisos',
  issuesDegraded: 'Alguns registros não puderam ser lidos; eles estão listados acima.',
  deployments: 'Implantações de inferência', deploymentHealth: 'Saúde', deploymentModel: 'Modelo servido',
  deploymentNode: 'Máquina', deploymentRouter: 'Roteador',
  deploymentNone: 'O ModelInfer não retornou implantações de inferência.',
  deploymentUnavailable: 'As implantações de inferência não podem ser lidas no momento.',
  deploymentStart: 'Iniciar implantação', deploymentStop: 'Parar implantação',

  skip: 'Ignorar', close: 'Encerrar diagnóstico', tagged: 'Imagens com tag sem referências de contêiner',
} satisfies Record<VosOpsKey, string>
const hostLabels = {
  'host-start': 'hostStart', 'host-stop': 'hostStop', 'host-restart': 'hostRestart', 'host-remove': 'hostRemove',
} as const
type Action = 'restart' | 'stop-container' | 'remove-container' | 'remove-image'
  | 'backend-start' | 'backend-stop'
  | 'deployment-start' | 'deployment-stop'
  | 'node-rescan' | 'node-drain' | 'node-undrain' | 'node-revoke' | keyof typeof hostLabels
type Inventory = {
  apps: { appId: string; version: string; state: string; lastError: string }[]
  containers: {
    id: string
    name: string
    image: string
    state: string
    status: string
    cleanup: boolean
    stoppable: boolean
    stack: { appId: string; version: string; project: string }
  }[]
  publishedPorts: { hostPort: number; containerPort: number; protocol: string; address: string; container: string; appId: string | null }[]
  unusedImages: { id: string; created: number; bytes: number }[]
  unreferencedTaggedImages: { id: string; tags: string[]; bytes: number }[]
}
type RemovalResult = { id: string; removed: boolean; error?: string }
type TargetSummary = {
  id?: string
  appId?: string
  name?: string
  image?: string
  tags?: string[]
  version?: string
  stack?: { version: string }
}
type Preview = { action: Action; confirmation: string; targetId: string; target: unknown }
type NodeApp = { appId: string; version: string; state: string; error: string | null }
type NodeRow = {
  id: string
  name: string
  local: boolean
  kind: string
  managed: boolean
  /** The SSH register's own id when the scheduler view was merged with its
      managed record; deployments and backends name their machine by it. */
  managedId?: string
  status: string
  health: string | null
  draining: boolean
  observedAt: string | null
  fresh: boolean | null
  apps: { count: number; rows: NodeApp[]; observedAt: string | null; fresh: boolean; error: string | null } | null
  arch: string | null
  gpuModel: string | null
  profile: string | null
  capabilities: string[]
}
type Catalog = {
  source: 'scheduler' | 'local-fallback' | 'cache'
  error: string | null
  stale: boolean
  nodes: NodeRow[]
}
type NodeApps = { node: string; apps: NodeApp[]; observedAt: string | null; fresh: boolean; error: string | null }
type BackendRow = {
  id: string
  appId: string
  image: string
  targetKind: string
  targetId: string
  host: string | null
  port: number | null
  endpoint: string | null
  state: string
  error: string | null
  updatedAt: string | null
  container: { id: string; image: string; state: string; status: string } | null
  probe: { ok: boolean; status: number | null; ms: number; error: string | null } | null
}
type Backends = {
  available: boolean
  error: string | null
  node: string | null
  truncated: boolean
  total: number
  backends: BackendRow[]
}
type DeploymentNode = { id: string; name: string; host: string | null; status: string | null; role: string | null }
type DeploymentRow = {
  id: string
  name: string
  card: string | null
  model: string | null
  engine: string | null
  state: string
  desiredState: string | null
  health: string | null
  head: DeploymentNode | null
  nodes: DeploymentNode[]
  port: number | null
  router: string | null
  error: string | null
  routerError: string | null
  updatedAt: string | null
}
type Deployments = {
  available: boolean
  error: string | null
  truncated: boolean
  total: number
  deployments: DeploymentRow[]
}
type Issue = {
  level: 'error' | 'warning'
  kind: string
  code: string
  detail: string | null
  subject: string | null
  node: { id: string; name: string } | null
}
type Issues = {
  generatedAt: string
  counts: { error: number; warning: number }
  issues: Issue[]
  machines: number
  deploymentRows: DeploymentRow[]
  sources: {
    catalog: { available: boolean; error: string | null; stale: boolean }
    backends: { available: boolean; truncated?: boolean; error?: string }
    deployments: { available: boolean; total?: number; truncated?: boolean; error?: string }
  }
}
type Finding = { code: string; level: string; subject?: string; detail?: string | null }
type NodeDiagnosis = {
  node: NodeRow
  catalog: { source: Catalog['source']; error: string | null; stale: boolean; observedAt: string | null }
  apps: {
    total: number
    byState: Record<string, number>
    fresh: boolean
    observedAt: string | null
    error: string | null
    failing: { appId: string; version: string; state: string; error: string | null }[]
  } | null
  backends: {
    total: number
    scoped: number
    truncated: boolean
    byState: Record<string, number>
    failing: BackendRow[]
  } | null
  findings: Finding[]
}

/** Every action names one dictionary entry; the record keeps that total. */
const actionLabels: Record<Action, VosOpsKey> = {
  ...hostLabels,
  restart: 'restart', 'stop-container': 'stopContainer',
  'remove-container': 'removeContainer', 'remove-image': 'removeImage',
  'backend-start': 'backendStart', 'backend-stop': 'backendStop',
  'deployment-start': 'deploymentStart', 'deployment-stop': 'deploymentStop',
  'node-rescan': 'nodeRescan', 'node-drain': 'nodeDrain',
  'node-undrain': 'nodeUndrain', 'node-revoke': 'nodeRevoke',
}

function actionLabel(action: Action): VosOpsKey {
  return actionLabels[action]
}

/** One line of `state count` pairs for a diagnosis summary. */
function stateLine(counts: Record<string, number>): string {
  return Object.entries(counts).map(([state, count]) => `${state} ${count}`).join(' · ')
}

/**
 * Read the error code of one refused VOS operations request.
 * @param response - the refusal response.
 * @returns the code the endpoint named, or undefined when it named none.
 */
async function errorCode(response: Response): Promise<string | undefined> {
  const body: unknown = await response.json().catch(() => undefined)
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return undefined
  const { error } = body as Record<string, unknown>
  return typeof error === 'string' ? error : undefined
}

function currentSessionId(): string | undefined {
  try {
    const raw = localStorage.getItem('dsh.sessions.current')
    if (raw === null) return undefined
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return undefined
    const sessionId = (parsed as { sessionId?: unknown }).sessionId
    return typeof sessionId === 'string' && sessionId !== '' ? sessionId : undefined
  } catch {
    return undefined
  }
}

async function request<T>(path: string, grant?: string, body?: object): Promise<T> {
  const sessionId = currentSessionId()
  const response = await fetch('/__vh/vos-ops/' + path, {
    method: body ? 'POST' : 'GET', cache: 'no-store', credentials: 'same-origin',
    headers: { 'x-vh-ops': '1', ...(grant ? { 'x-vh-ops-grant': grant } : {}),
      ...(sessionId === undefined ? {} : { 'x-dsh-session-id': sessionId }),
      ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  if (!response.ok) {
    const error = await errorCode(response)
    if (error === 'target-changed') throw new Error('targetChanged')
    if (error === 'image-delete-conflict') throw new Error('imageDeleteConflict')
    if (error === 'confirmation-unavailable') throw new Error('confirmationUnavailable')
    // The scheduler refusing this account is not an expired VOS session, and
    // clearing the grant would send the administrator after the wrong fix.
    if (error === 'scheduler-forbidden' || error === 'scheduler-rejected' || error === 'inference-rejected') {
      throw new Error(error === 'scheduler-forbidden' ? 'schedulerForbidden' : 'schedulerFailed')
    }
    throw new Error(String(response.status))
  }
  return response.json() as Promise<T>
}

export function VosOpsSection({ t }: PropsLocale<'settings.vh-ops'>) {
  const [grant, setGrant] = useState<string>()
  const [inventory, setInventory] = useState<Inventory>()
  const [preview, setPreview] = useState<Preview>()
  const [log, setLog] = useState<{ id: string; text: string }>()
  const [appStatus, setAppStatus] = useState<unknown>()
  const [port, setPort] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<VosOpsKey>()
  const [task, setTask] = useState<string>()
  const [nodes, setNodes] = useState<NodeRow[]>()
  const [node, setNode] = useState('local')
  const [nodeApps, setNodeApps] = useState<NodeApps>()
  const [nodeNote, setNodeNote] = useState<VosOpsKey>()
  const [backends, setBackends] = useState<Backends>()
  const [deployments, setDeployments] = useState<Deployments>()
  const [issues, setIssues] = useState<Issues>()
  const [backendLog, setBackendLog] = useState<{ id: string; text: string }>()
  const [backendFacts, setBackendFacts] = useState<unknown>()
  const [diagnosis, setDiagnosis] = useState<NodeDiagnosis>()
  const run = async (operation: () => Promise<void>) => {
    setBusy(true)
    setMessage(undefined)
    setTask(undefined)
    try {
      await operation()
    } catch (error) {
      const status = error instanceof Error ? error.message : ''
      if (status === 'schedulerForbidden' || status === 'schedulerFailed') {
        setMessage(status)
      } else if (status === '401' || status === '403') {
        setGrant(undefined)
        setInventory(undefined)
        setPreview(undefined)
        setLog(undefined)
        setAppStatus(undefined)
        setDeployments(undefined)
        setIssues(undefined)
        setMessage('forbidden')
      } else {
        setMessage(status === 'targetChanged' || status === 'imageDeleteConflict' ? status : 'failed')
      }
    } finally {
      setBusy(false)
    }
  }
  const loadBackends = async (value: string, id: string) => {
    const query = id === 'local' ? '' : '?node=' + encodeURIComponent(id)
    setBackends(await request<Backends>('backends' + query, value).catch(() => undefined))
  }
  const loadMachines = async (value: string, id: string) => {
    const query = id === 'local' ? '' : '?node=' + encodeURIComponent(id)
    // One round trip each, in parallel: the panel renders these sections
    // together, and the problem list already carries the deployment rows.
    const [catalog, ledger, report] = await Promise.all([
      request<Catalog>('nodes', value),
      request<Backends>('backends' + query, value).catch(() => undefined),
      request<Issues>('issues', value).catch(() => undefined),
    ])
    setNodes(catalog.nodes)
    setNodeNote(catalog.stale ? 'nodeStaleData'
      : catalog.source === 'local-fallback' ? 'nodesNone' : undefined)
    setBackends(ledger)
    setIssues(report)
    setDeployments(report && {
      available: report.sources.deployments.available,
      error: report.sources.deployments.error ?? null,
      truncated: report.sources.deployments.truncated === true,
      total: report.sources.deployments.total ?? 0,
      deployments: report.deploymentRows,
    })
  }
  const authorize = () => run(async () => {
    const result = await request<{ grant: string }>('authorize', undefined, {})
    setGrant(result.grant)
    setPreview(undefined)
    setLog(undefined)
    setAppStatus(undefined)
    setNode('local')
    setNodeApps(undefined)
    setDiagnosis(undefined)
    await loadMachines(result.grant, 'local')
    setInventory(await request<Inventory>('inventory', result.grant))
  })
  const selectNode = (id: string) => run(async () => {
    setNode(id)
    setPreview(undefined)
    setLog(undefined)
    setAppStatus(undefined)
    setNodeApps(undefined)
    setDiagnosis(undefined)
    if (!grant) return
    await loadBackends(grant, id)
    if (id === 'local') {
      setInventory(await request<Inventory>('inventory', grant))
      return
    }
    setNodeApps(await request<NodeApps>('nodes/apps?node=' + encodeURIComponent(id), grant))
  })
  // A backend that runs on this machine has its own container, so its logs and
  // exit facts are readable here; one on another machine answers not-on-this-machine.
  const readBackendLogs = (id: string) => run(async () => {
    setBackendLog(undefined)
    setBackendLog(await request<{ id: string; text: string }>(
      'backend-logs?id=' + encodeURIComponent(id), grant))
  })
  const diagnoseBackend = (id: string) => run(async () => {
    setBackendFacts(undefined)
    setBackendFacts(await request('backend-diagnose?id=' + encodeURIComponent(id), grant))
  })
  const diagnoseNode = () => run(async () => {
    setDiagnosis(undefined)
    setDiagnosis(await request<NodeDiagnosis>(
      'nodes/diagnose?node=' + encodeURIComponent(node), grant))
  })
  const prepare = (action: Action, id: string) => run(async () => {
    setPreview(undefined)
    setPreview(await request<Preview>('preview', grant, { action, id }))
  })
  const execute = (pending: Preview) => run(async () => {
    setPreview(undefined)
    const result = await request<{ taskId: string | null }>('execute', grant, {
      confirmation: pending.confirmation, targetId: pending.targetId,
    })
    setMessage('accepted')
    if (result.taskId) setTask(result.taskId)
  })
  const pre = { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 260, overflow: 'auto' } as const
  const selected = node === 'local' ? undefined : nodes?.find(row => row.id === node)
  const button = (label: VosOpsKey, onClick: () => void | Promise<void>) =>
    <button type="button" disabled={busy} onClick={() => { void onClick() }}>{t(label)}</button>

  return <div>
    <p>{t('description')}</p>
    {button('authorize', authorize)}{' '}
    {grant && button('refresh', () => run(async () => {
      setPreview(undefined)
      setDiagnosis(undefined)
      await loadMachines(grant, node)
      if (node === 'local') setInventory(await request<Inventory>('inventory', grant))
      else setNodeApps(await request<NodeApps>('nodes/apps?node=' + encodeURIComponent(node), grant))
    }))}
    {grant && button('close', () => run(async () => {
      await request('close', grant, {})
      setGrant(undefined)
      setInventory(undefined)
      setLog(undefined)
      setAppStatus(undefined)
      setPreview(undefined)
      setDeployments(undefined)
      setIssues(undefined)
      setBackends(undefined)
      setBackendLog(undefined)
      setBackendFacts(undefined)
      setNodes(undefined)
    }))}
    {busy && <p role="status">{t('busy')}</p>}
    {message && <p role="status">{t(message)} {task && <code>{task}</code>}</p>}
    {preview && <section aria-label={t('confirm')}>
      <h3>{t(actionLabel(preview.action))}</h3>
      <p>{t('confirmation')}</p>
      <pre style={pre}>{JSON.stringify(preview.target, null, 2)}</pre>
      {button('confirm', () => void execute(preview))}{' '}
      {button('skip', () => { setPreview(undefined) })}
    </section>}
    {issues && <section aria-label={t('issues')}>
      <h3>{t('issues')} · {t('issueErrors')} {issues.counts.error} · {t('issueWarnings')} {issues.counts.warning}</h3>
      {/* A register that could not be read is part of the answer, not a reason
          to claim the deployment is clean. */}
      {Object.values(issues.sources).some(source => !source.available) &&
        <p role="status">{t('issuesDegraded')}</p>}
      {!issues.issues.length && <p>{t('issuesNone')}</p>}
      <ul>{issues.issues.map((issue, index) => <li key={index}>
        <code>{issue.code}</code> · {issue.level}
        {issue.node && <> · {issue.node.name}</>}
        {issue.subject && <> · <code>{issue.subject}</code></>}
        {issue.detail && <> · {issue.detail}</>}
      </li>)}</ul>
    </section>}
    {deployments && <section aria-label={t('deployments')}>
      <h3>{t('deployments')}</h3>
      {!deployments.available && <p role="status">{t('deploymentUnavailable')}
        {deployments.error && <> · <code>{deployments.error}</code></>}</p>}
      {deployments.available && deployments.truncated && <p role="status">{t('backendTruncated')}</p>}
      {deployments.available && deployments.deployments.length === 0 && <p>{t('deploymentNone')}</p>}
      <ul>{deployments.deployments.map(row => <li key={row.id}>
        <strong>{row.name}</strong> · {row.state}
        {row.health && <>{' · '}{t('deploymentHealth')} {row.health}</>}
        {row.model && <>{' · '}{t('deploymentModel')} {row.model}</>}
        {row.head && <>{' · '}{t('deploymentNode')} {row.head.name}{row.head.host ? ` (${row.head.host})` : ''}</>}
        {row.router && <>{' · '}{t('deploymentRouter')} {row.router}</>}
        {row.error && <>{' · '}<code>{row.error}</code></>}
        {row.updatedAt && <>{' · '}{t('nodeObserved')} <code>{row.updatedAt}</code></>}
        {/* Repair eligibility mirrors the backend register: start a stopped or
            failed deployment, stop one that is serving or degraded. The gateway
            re-reads the state when the confirmation is applied. */}
        {' '}{['stopped', 'failed'].includes(row.state) &&
          button('deploymentStart', () => prepare('deployment-start', row.id))}
        {['running', 'degraded'].includes(row.state) &&
          button('deploymentStop', () => prepare('deployment-stop', row.id))}
      </li>)}</ul>
    </section>}
    {nodes && <section aria-label={t('nodes')}>
      <h3>{t('nodes')}</h3>
      <p><a href="/#/app/app-drawer/com.ictrek.v-scheduler/nodes" target="_top">{t('schedulerManage')}</a></p>
      <p><a href="/#/app/app-drawer/com.ictrek.image-studio/image-studio" target="_top">{t('imageStudioManage')}</a></p>
      {nodeNote && <p role="status">{t(nodeNote)}</p>}
      {nodes.length > 1
        ? <label>{t('targetNode')}{' '}
          <select value={node} disabled={busy} onChange={event => void selectNode(event.target.value)}>
            {nodes.map(row => <option key={row.id} value={row.id}>
              {(row.local ? t('nodeLocal') : row.name) + ' · ' + row.status + (row.health ? ' · ' + row.health : '')}
            </option>)}
          </select>
        </label>
        : <p>{t('nodeLocal')} · {nodes[0]?.name}</p>}
      {grant && <> {button('nodeDiagnose', diagnoseNode)}</>}
      <ul>{nodes.map(row => <li key={row.id}>
        <strong>{row.local ? t('nodeLocal') : row.name}</strong>
        {' · '}{row.status}
        {/* A managed machine reports no health verdict and no observation, so
            those fields are omitted instead of printing "unknown" twice. */}
        {row.health && <>{' · '}{t('nodeHealth')} {row.health}</>}
        {/* An observation-only machine carries no budget, so it must never read
            as a target that can be drained, revoked or scheduled. */}
        {!row.local && !row.managed && <>{' · '}{t('nodeObservationOnly')}</>}
        {row.fresh !== null && <>{' · '}{row.fresh ? t('nodeFresh') : t('nodeStale')}</>}
        {row.draining && <>{' · '}{t('nodeDraining')}</>}
        {row.arch && <>{' · '}{row.arch}</>}
        {row.gpuModel && <>{' · '}{row.gpuModel}</>}
        {row.profile && <>{' · '}{row.profile}</>}
        {row.observedAt && <>{' · '}{t('nodeObserved')} <code>{row.observedAt}</code></>}
        {/* Machine actions act on the scheduler's own registers: an SSH machine
            can be rescanned, a schedulable node drained, resumed or revoked.
            This machine is not one of them, so it gets no such button. */}
        {!row.local && row.capabilities.includes('rescan') &&
          <> {' '}{button('nodeRescan', () => prepare('node-rescan', row.id))}</>}
        {!row.local && row.managed && <> {' '}{row.draining
          ? button('nodeUndrain', () => prepare('node-undrain', row.id))
          : button('nodeDrain', () => prepare('node-drain', row.id))}
        {' '}{button('nodeRevoke', () => prepare('node-revoke', row.id))}</>}
      </li>)}</ul>
    </section>}
    {diagnosis && <section aria-label={t('nodeFindings')}>
      <h3>{t('nodeFindings')}</h3>
      <p>{diagnosis.node.name || diagnosis.node.id} · {diagnosis.node.status}
        {' · '}{diagnosis.catalog.source}
        {diagnosis.catalog.error && <> · <code>{diagnosis.catalog.error}</code></>}</p>
      <ul>{diagnosis.findings.map((finding, index) => <li key={index}>
        <code>{finding.code}</code> · {finding.level}
        {finding.subject && <> · <code>{finding.subject}</code></>}
        {finding.detail && <> · {finding.detail}</>}
      </li>)}</ul>
      {!diagnosis.findings.length && <p>{t('none')}</p>}
      {diagnosis.apps && <p>{t('nodeApps')}: {stateLine(diagnosis.apps.byState)}</p>}
      {diagnosis.backends && <p>{t('nodeInstanceStates')}: {stateLine(diagnosis.backends.byState)}
        {diagnosis.backends.truncated && <> · {t('backendTruncated')}</>}</p>}
    </section>}
    {node !== 'local' && <section aria-label={t('nodeApps')}>
      <h3>{t('nodeApps')}</h3>
      {/* A machine whose VOS is not collected has no application list at all;
          saying "stale" would imply an earlier one existed. */}
      {selected?.capabilities.includes('apps') !== true
        ? <p>{t('nodeHardwareOnly')}</p>
        : <>
          <p>{t('nodeRemoteOnly')}</p>
          {nodeApps && nodeApps.node === node && (nodeApps.apps.length > 0
            ? <ul>{nodeApps.apps.map(app => <li key={app.appId}>
              <strong>{app.appId}</strong> {app.version} · {app.state}
              {app.error && <> · <code>{app.error}</code></>}
            </li>)}</ul>
            : <p>{nodeApps.fresh ? t('none') : t('nodeStale')}</p>)}
        </>}
    </section>}
    {backends && <section aria-label={t('backends')}>
      <h3>{t('backends')}</h3>
      {!backends.available && <p role="status">{t('backendUnavailable')}</p>}
      {backends.available && backends.truncated && <p role="status">{t('backendTruncated')}</p>}
      {backends.available && backends.backends.length === 0 &&
        <p>{backends.node && backends.node !== 'local' ? t('none') : t('backendNone')}</p>}
      <ul>{backends.backends.map(backend => <li key={backend.id}>
        <strong>{backend.appId}</strong> · {backend.image}
        {' · '}{t('backendState')} {backend.state}
        {backend.endpoint && <>{' · '}{t('backendEndpoint')} <code>{backend.endpoint}</code></>}
        {backend.error && <>{' · '}{t('backendError')} <code>{backend.error}</code></>}
        {' '}{['stopped', 'failed'].includes(backend.state) &&
          button('backendStart', () => prepare('backend-start', backend.id))}
        {['running', 'pending', 'cleanup_failed'].includes(backend.state) &&
          button('backendStop', () => prepare('backend-stop', backend.id))}
        {' '}{button('logs', () => readBackendLogs(backend.id))}
        {button('backendDiagnose', () => diagnoseBackend(backend.id))}
      </li>)}</ul>
      {backendLog && <section aria-label={t('logs')}>
        <code>{backendLog.id}</code> {button('closeFacts', () => { setBackendLog(undefined) })}
        <pre style={pre}>{backendLog.text || t('none')}</pre>
      </section>}
      {backendFacts !== undefined && <section aria-label={t('backendDiagnose')}>
        {button('closeFacts', () => { setBackendFacts(undefined) })}
        <pre style={pre}>{JSON.stringify(backendFacts, null, 2)}</pre>
      </section>}
    </section>}
    {inventory && <>
      <h3>{t('applications')}</h3>
      {appStatus !== undefined && <pre style={pre}>{JSON.stringify(appStatus, null, 2)}</pre>}
      <ul>{inventory.apps.map(app => <li key={app.appId}>
        <strong>{app.appId}</strong> {app.version} · {app.state}{' '}
        {button('status', () => run(async () => {
          setAppStatus(await request('status?id=' + encodeURIComponent(app.appId), grant))
        }))}{' '}
        {app.state === 'installed' && app.appId !== 'com.ictrek.v-harness' &&
          button('restart', () => prepare('restart', app.appId))}
        {app.lastError && <pre style={pre}>{app.lastError}</pre>}
      </li>)}</ul>
      <h3>{t('containers')}</h3>
      {log && <section aria-label={t('logs')}>
        <code>{log.id}</code> {button('closeLogs', () => { setLog(undefined) })}
        <pre style={pre}>{log.text || t('none')}</pre>
      </section>}
      <ul>{inventory.containers.map(container => <li key={container.id}>
        <strong>{container.name}</strong> · {container.stack.version} · {container.status}{' '}
        {button('logs', () => run(async () => {
          setLog(await request<{ id: string; text: string }>('logs?id=' + container.id, grant))
        }))}{' '}
        {container.stoppable && button('stopContainer', () => prepare('stop-container', container.id))}
        {container.cleanup && container.stack.appId !== 'com.ictrek.v-harness' &&
          button('removeContainer', () => prepare('remove-container', container.id))}
      </li>)}</ul>
      <h3>{t('ports')}</h3>
      <label>{t('port')} <input type="search" inputMode="numeric" value={port} onChange={(e) => { setPort(e.target.value) }} /></label>
      <ul>{inventory.publishedPorts.filter(p => !port || String(p.hostPort) === port.trim()).map((p, i) =>
        <li key={i}><code>{p.address}:{p.hostPort}/{p.protocol}</code> → {p.container}:{p.containerPort}</li>)}</ul>
      <h3>{t('images')}</h3>
      <p>{t('cleanup')}</p>
      {!inventory.unusedImages.length && <p>{t('none')}</p>}
      <ul>{inventory.unusedImages.map(image => <li key={image.id}>
        <code style={{ overflowWrap: 'anywhere' }}>{image.id}</code> · {(image.bytes / (1024 * 1024)).toFixed(1)} MiB{' '}
        {button('removeImage', () => prepare('remove-image', image.id))}
      </li>)}</ul>
      <h3>{t('tagged')}</h3>
      <ul>{inventory.unreferencedTaggedImages.map(image => <li key={image.id}>
        {image.tags.join(', ')} · {(image.bytes / (1024 * 1024)).toFixed(1)} MiB{' '}
        {button('removeImage', () => prepare('remove-image', image.id))}
      </li>)}</ul>
    </>}
  </div>
}

type ConversationProposal = Preview | {
  action: Action
  confirmation: string
  targetIds: string[]
  targets: TargetSummary[]
}

/** Render a server-owned proposal in the active conversation. */
export function VosOpsConfirmation({ t, useSessions }: PropsLocale<'settings.vh-ops'> & PropsRuntime<'shell.overlay'>) {
  const sessionId = useSessions(s => Object.values(s.byId).find(row => (row.retainedBy.mainView ?? 0) > 0)?.id)
  const [hostMode, setHostMode] = useState<{ sessionId: string; enabled: boolean }>()
  const [hostPrompt, setHostPrompt] = useState(false)
  const [hostError, setHostError] = useState(false)
  const [hostBusy, setHostBusy] = useState(false)
  const [pending, setPending] = useState<{ sessionId: string; proposal: ConversationProposal }>()
  const [result, setResult] = useState<{ sessionId: string; message: VosOpsKey; taskId?: string; results?: RemovalResult[] }>()
  const [busy, setBusy] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const settled = useRef<string>(undefined)
  const proposal = pending?.sessionId === sessionId ? pending?.proposal : undefined
  const outcome = result?.sessionId === sessionId ? result : undefined

  useEffect(() => {
    setHostPrompt(false)
    setHostError(false)
    if (!sessionId) return
    let active = true
    let timer: ReturnType<typeof setTimeout>
    const poll = async () => {
      try {
        const mode = await request<{ enabled: boolean }>('host-mode?sessionId=' + encodeURIComponent(sessionId)).catch(() => undefined)
        if (active) setHostMode(mode ? { sessionId, enabled: mode.enabled } : undefined)
        const data = await request<{ proposal: ConversationProposal | null }>('proposal?sessionId=' + encodeURIComponent(sessionId))
        if (active) setPending(data.proposal && data.proposal.confirmation !== settled.current
          ? { sessionId, proposal: data.proposal } : undefined)
      } catch {
        if (active) setPending(undefined)
      } finally {
        if (active) timer = setTimeout(() => void poll(), 2500)
      }
    }
    void poll()
    return () => { active = false; clearTimeout(timer) }
  }, [sessionId])

  useEffect(() => {
    const element = dialog.current
    if (element && !element.open) element.showModal()
  }, [proposal?.confirmation, outcome])

  const settle = async (approved: boolean) => {
    if (!sessionId || !proposal || busy) return
    setBusy(true)
    settled.current = proposal.confirmation
    try {
      const response = await request<{ taskId?: string; results?: RemovalResult[] }>('confirm-proposal?sessionId=' + encodeURIComponent(sessionId),
        undefined, { confirmation: proposal.confirmation, approved, ...(approved ? ('targetIds' in proposal ? { targetIds: proposal.targetIds } : { targetId: proposal.targetId }) : {}) })
      if (approved) setResult({ sessionId, message: 'accepted', ...(response.results ? { results: response.results } : {}), ...(response.taskId ? { taskId: response.taskId } : {}) })
    } catch (error) {
      const code = error instanceof Error ? error.message : ''
      const message = code === 'targetChanged' || code === 'confirmationUnavailable' || code === 'imageDeleteConflict' ? code : 'failed'
      setResult({ sessionId, message })
    } finally {
      setPending(undefined)
      setBusy(false)
    }
  }
  const activeHostMode = hostMode?.sessionId === sessionId ? hostMode : undefined
  // The prompt floats over the conversation. Without an explicit panel it
  // inherits the chat's muted text color and disappears into the background.
  const panel = { background: '#1f2530', color: '#edf0f4', border: '1px solid #414b5c',
    borderRadius: 8, padding: '0.75rem 1rem', boxShadow: '0 6px 24px rgba(0, 0, 0, 0.4)' } as const
  const setHostEnabled = async (enabled: boolean) => {
    if (!sessionId || hostBusy) return
    setHostBusy(true)
    setHostError(false)
    try {
      const mode = await request<{ enabled: boolean }>('host-mode?sessionId=' + encodeURIComponent(sessionId),
        undefined, { enabled })
      setHostMode({ sessionId, enabled: mode.enabled })
      setHostPrompt(false)
    } catch {
      setHostError(true)
    } finally {
      setHostBusy(false)
    }
  }
  return <>
    {activeHostMode && <aside aria-label={t('hostManagement')} style={{ position: 'fixed', top: '4rem', right: '1rem', zIndex: 10, maxWidth: 'min(24rem, 90vw)' }}>
      {hostPrompt ? <section role="group" aria-label={t('hostManagement')} style={panel}>
        <p style={{ margin: '0 0 0.5rem' }}>{t('hostDescription')}</p>
        <button type="button" disabled={hostBusy} onClick={() => void setHostEnabled(true)}>{t('hostEnable')}</button>{' '}
        <button type="button" disabled={hostBusy} onClick={() => { setHostPrompt(false) }}>{t('cancel')}</button>
      </section> : <button type="button" disabled={hostBusy} onClick={() => {
        if (activeHostMode.enabled) void setHostEnabled(false)
        else setHostPrompt(true)
      }}>{t(activeHostMode.enabled ? 'hostDisable' : 'hostManagement')}</button>}
      {hostError && <p role="alert" style={panel}>{t('failed')}</p>}
    </aside>}
    {(proposal || outcome) && <dialog ref={dialog} aria-label={t('proposalTitle')} onCancel={(event) => {
      event.preventDefault()
      if (proposal) void settle(false)
      else setResult(undefined)
    }} style={{ maxWidth: 'min(640px, 90vw)', maxHeight: '80vh', overflow: 'auto', padding: '1.25rem' }}>
      <h3>{t('proposalTitle')}</h3>
      {outcome && <p role="status">{t(outcome.message)} {outcome.taskId && <code>{outcome.taskId}</code>}</p>}
      {outcome?.results && <ul>{outcome.results.map(item => <li key={item.id}>
        {t(item.removed ? 'removed' : 'removalFailed')} · <code>{item.id}</code>
        {item.error === 'image-delete-conflict' && <div>{t('imageDeleteConflict')}</div>}
      </li>)}</ul>}
      {proposal ? <section key={proposal.confirmation}>
        <p>{t('pending')}</p>
        <p>{t(actionLabel(proposal.action))}</p>
        <ul aria-label={t('targetList')} style={{ overflowWrap: 'anywhere' }}>
          {('targets' in proposal ? proposal.targets : [proposal.target as TargetSummary]).map((target, index) => {
            const id = 'targetIds' in proposal ? proposal.targetIds[index] : proposal.targetId
            const version = target.stack?.version ?? target.version
            return <li key={id}>
              {target.name && <div>{t('targetName')} · {target.name}</div>}
              {target.image && <div>{t('targetImage')} · {target.image}</div>}
              {!!target.tags?.length && <div>{t('targetImage')} · {target.tags.join(', ')}</div>}
              {version && <div>{t('targetVersion')} · {version}</div>}
              <div>{t('targetIdLabel')} · <code>{id}</code></div>
            </li>
          })}
        </ul>
        <button type="button" disabled={busy} onClick={() => void settle(true)}>{t('confirm')}</button>{' '}
        <button type="button" disabled={busy} onClick={() => void settle(false)}>{t('skip')}</button>
      </section> : <button type="button" onClick={() => { setResult(undefined) }}>{t('cancel')}</button>}
    </dialog>}
  </>
}
