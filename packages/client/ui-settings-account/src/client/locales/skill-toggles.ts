/** Copy for the shipped-skill switches in VOS settings. */

export type SkillTogglesKey =
  | 'title' | 'description' | 'services' | 'tools' | 'empty' | 'loading' | 'failed' | 'saveFailed'

/** English copy for the shipped-skill switches in VOS settings. */
export const skillTogglesEn = {
  title: 'Product skills',
  description: 'A skill switched off here leaves the Agent\'s catalog for this account only. Its files stay on disk, and switching it back takes effect immediately.',
  services: 'VOS services',
  tools: 'Authoring tools',
  empty: 'Nothing to manage yet.',
  loading: 'Loading skills…',
  failed: 'Could not load the skill list. Reopen this section to retry.',
  saveFailed: 'The change was not saved. Check the connection and try again.',
} satisfies Record<SkillTogglesKey, string>

/** Chinese copy for the shipped-skill switches in VOS settings. */
export const skillTogglesZh: Record<keyof typeof skillTogglesEn, string> = {
  title: '产品技能',
  description: '在这里关闭的技能只会从当前账户的 Agent 技能列表里移除，文件仍保留在磁盘上；重新打开立即生效。',
  services: 'VOS 服务',
  tools: '创作工具',
  empty: '暂无可管理的技能。',
  loading: '正在加载技能…',
  failed: '无法加载技能列表，请重新打开此页面重试。',
  saveFailed: '改动未保存。请检查连接后重试。',
}

/** Japanese copy for the shipped-skill switches in VOS settings. */
export const skillTogglesJa = {
  title: '製品スキル',
  description: 'ここでオフにしたスキルは、このアカウントの Agent のカタログからだけ削除されます。ファイルはディスクに残り、再度オンにするとすぐに有効になります。',
  services: 'VOS サービス',
  tools: '作成ツール',
  empty: '管理できるスキルはありません。',
  loading: 'スキルを読み込み中…',
  failed: 'スキル一覧を読み込めませんでした。このセクションを再度開いて再試行してください。',
  saveFailed: '変更が保存されませんでした。接続を確認して再試行してください。',
} satisfies Record<SkillTogglesKey, string>

/** Spanish copy for the shipped-skill switches in VOS settings. */
export const skillTogglesEs = {
  title: 'Habilidades del producto',
  description: 'Desactivar una habilidad aquí la elimina del catálogo del Agent solo para esta cuenta. Sus archivos permanecen en disco y volver a activarla tiene efecto inmediato.',
  services: 'Servicios VOS',
  tools: 'Herramientas de creación',
  empty: 'Aún no hay nada que gestionar.',
  loading: 'Cargando habilidades…',
  failed: 'No se pudo cargar la lista de habilidades. Vuelve a abrir esta sección para intentarlo de nuevo.',
  saveFailed: 'No se guardó el cambio. Comprueba la conexión e inténtalo de nuevo.',
} satisfies Record<SkillTogglesKey, string>

/** French copy for the shipped-skill switches in VOS settings. */
export const skillTogglesFr = {
  title: 'Compétences produit',
  description: 'Désactiver une compétence ici la retire du catalogue de l\'Agent pour ce compte uniquement. Ses fichiers restent sur le disque et la réactiver prend effet immédiatement.',
  services: 'Services VOS',
  tools: 'Outils de création',
  empty: 'Rien à gérer pour le moment.',
  loading: 'Chargement des compétences…',
  failed: 'Impossible de charger la liste des compétences. Rouvrez cette section pour réessayer.',
  saveFailed: 'La modification n\'a pas été enregistrée. Vérifiez la connexion et réessayez.',
} satisfies Record<SkillTogglesKey, string>

/** German copy for the shipped-skill switches in VOS settings. */
export const skillTogglesDe = {
  title: 'Produkt-Skills',
  description: 'Ein hier deaktivierter Skill wird nur für dieses Konto aus dem Katalog des Agent entfernt. Seine Dateien bleiben auf der Platte, und das erneute Aktivieren wirkt sofort.',
  services: 'VOS-Dienste',
  tools: 'Erstellungstools',
  empty: 'Noch nichts zu verwalten.',
  loading: 'Skills werden geladen…',
  failed: 'Die Skill-Liste konnte nicht geladen werden. Öffnen Sie diesen Abschnitt erneut, um es zu versuchen.',
  saveFailed: 'Die Änderung wurde nicht gespeichert. Prüfen Sie die Verbindung und versuchen Sie es erneut.',
} satisfies Record<SkillTogglesKey, string>

/** Russian copy for the shipped-skill switches in VOS settings. */
export const skillTogglesRu = {
  title: 'Навыки продукта',
  description: 'Навык, отключённый здесь, исчезает из каталога Agent только для этой учётной записи. Его файлы остаются на диске, а повторное включение действует немедленно.',
  services: 'Службы VOS',
  tools: 'Инструменты создания',
  empty: 'Пока нечем управлять.',
  loading: 'Загрузка навыков…',
  failed: 'Не удалось загрузить список навыков. Откройте этот раздел снова, чтобы повторить попытку.',
  saveFailed: 'Изменение не сохранено. Проверьте соединение и повторите попытку.',
} satisfies Record<SkillTogglesKey, string>

/** Portuguese copy for the shipped-skill switches in VOS settings. */
export const skillTogglesPt = {
  title: 'Habilidades do produto',
  description: 'Desativar uma habilidade aqui a remove do catálogo do Agent apenas para esta conta. Seus arquivos permanecem em disco e reativá-la tem efeito imediato.',
  services: 'Serviços VOS',
  tools: 'Ferramentas de criação',
  empty: 'Ainda não há nada para gerenciar.',
  loading: 'Carregando habilidades…',
  failed: 'Não foi possível carregar a lista de habilidades. Reabra esta seção para tentar novamente.',
  saveFailed: 'A alteração não foi salva. Verifique a conexão e tente novamente.',
} satisfies Record<SkillTogglesKey, string>
