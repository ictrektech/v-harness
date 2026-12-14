/** Copy for the correctness-gate standard specs section in VOS settings. */

export type SpecsKey =
  | 'title' | 'description' | 'uploadLabel' | 'uploadHint' | 'uploading'
  | 'uploads' | 'uploadsEmpty' | 'packs' | 'packsEmpty' | 'delete'
  | 'loading' | 'failed' | 'uploadFailed' | 'deleteFailed'

/** English copy for the standard specs section in VOS settings. */
export const specsEn = {
  title: 'Standard specs',
  description: 'Upload your organization\'s standard documents (format rules, requirements, templates). The Agent compiles them into a spec pack after you confirm it; deliverables are then checked against your specs instead of the built-in defaults.',
  uploadLabel: 'Upload standard documents',
  uploadHint: 'Word (.docx), Markdown or text, up to 20 MB per file.',
  uploading: 'Uploading…',
  uploads: 'Uploaded documents',
  uploadsEmpty: 'No standard documents uploaded yet; built-in defaults apply.',
  packs: 'Compiled spec packs',
  packsEmpty: 'No compiled spec packs yet. Ask the Agent in the chat to compile the uploaded documents.',
  delete: 'Delete',
  loading: 'Loading standard specs…',
  failed: 'Could not load standard specs. Reopen this section to retry.',
  uploadFailed: 'Upload failed. Check the file and connection, then try again.',
  deleteFailed: 'Delete failed. Check the connection and try again.',
} satisfies Record<SpecsKey, string>

/** Chinese copy for the standard specs section in VOS settings. */
export const specsZh: Record<keyof typeof specsEn, string> = {
  title: '规范管理',
  description: '上传本单位的规范文档（格式规则、要求、模板等）。Agent 会先编译成规范包，经你确认后生效；之后交付物按这里的规范核对，不再使用内置默认。',
  uploadLabel: '上传规范文档',
  uploadHint: '支持 Word（.docx）、Markdown 或文本，单文件不超过 20 MB。',
  uploading: '正在上传…',
  uploads: '已上传文档',
  uploadsEmpty: '还没有上传规范文档，当前使用内置默认规范。',
  packs: '已生效规范包',
  packsEmpty: '还没有编译好的规范包。在对话框里让 Agent 编译已上传的文档。',
  delete: '删除',
  loading: '正在加载规范…',
  failed: '无法加载规范列表，请重新打开此页面重试。',
  uploadFailed: '上传失败。请检查文件和连接后重试。',
  deleteFailed: '删除失败。请检查连接后重试。',
}

/** Japanese copy for the standard specs section in VOS settings. */
export const specsJa = {
  title: '規格管理',
  description: '所属組織の規格文書（書式ルール、要件、テンプレートなど）をアップロードします。Agent が仕様パックに編纂し、確認後に有効になります。以降の成果物は内蔵の既定値ではなくここの規格で照合されます。',
  uploadLabel: '規格文書をアップロード',
  uploadHint: 'Word（.docx）、Markdown、テキストに対応。1 ファイル 20 MB まで。',
  uploading: 'アップロード中…',
  uploads: 'アップロード済み文書',
  uploadsEmpty: 'アップロード済みの規格文書はありません。内蔵の既定値を使用しています。',
  packs: '有効な仕様パック',
  packsEmpty: '編纂済みの仕様パックはありません。チャットで Agent に文書の編纂を依頼してください。',
  delete: '削除',
  loading: '規格を読み込み中…',
  failed: '規格一覧を読み込めませんでした。このセクションを再度開いて再試行してください。',
  uploadFailed: 'アップロードに失敗しました。ファイルと接続を確認して再試行してください。',
  deleteFailed: '削除に失敗しました。接続を確認して再試行してください。',
} satisfies Record<SpecsKey, string>

/** Spanish copy for the standard specs section in VOS settings. */
export const specsEs = {
  title: 'Normas',
  description: 'Sube los documentos normativos de tu organización (reglas de formato, requisitos, plantillas). El Agent los compila en un paquete de normas tras tu confirmación; los entregables se revisan con estas normas en lugar de los valores predeterminados.',
  uploadLabel: 'Subir documentos normativos',
  uploadHint: 'Word (.docx), Markdown o texto, hasta 20 MB por archivo.',
  uploading: 'Subiendo…',
  uploads: 'Documentos subidos',
  uploadsEmpty: 'Aún no hay documentos normativos; se aplican los valores predeterminados.',
  packs: 'Paquetes de normas compilados',
  packsEmpty: 'Aún no hay paquetes de normas compilados. Pide al Agent en el chat que compile los documentos subidos.',
  delete: 'Eliminar',
  loading: 'Cargando normas…',
  failed: 'No se pudo cargar la lista de normas. Vuelve a abrir esta sección para intentarlo de nuevo.',
  uploadFailed: 'No se pudo subir el archivo. Revisa el archivo y la conexión e inténtalo de nuevo.',
  deleteFailed: 'No se pudo eliminar. Comprueba la conexión e inténtalo de nuevo.',
} satisfies Record<SpecsKey, string>

/** French copy for the standard specs section in VOS settings. */
export const specsFr = {
  title: 'Normes',
  description: 'Téléversez les documents normatifs de votre organisation (règles de mise en forme, exigences, modèles). L\'Agent les compile en un pack de normes après votre confirmation ; les livrables sont ensuite vérifiés avec ces normes au lieu des valeurs par défaut.',
  uploadLabel: 'Téléverser des documents normatifs',
  uploadHint: 'Word (.docx), Markdown ou texte, jusqu\'à 20 Mo par fichier.',
  uploading: 'Téléversement…',
  uploads: 'Documents téléversés',
  uploadsEmpty: 'Aucun document normatif pour le moment ; les valeurs par défaut s\'appliquent.',
  packs: 'Packs de normes compilés',
  packsEmpty: 'Aucun pack de normes compilé pour le moment. Demandez à l\'Agent dans le chat de compiler les documents téléversés.',
  delete: 'Supprimer',
  loading: 'Chargement des normes…',
  failed: 'Impossible de charger la liste des normes. Rouvrez cette section pour réessayer.',
  uploadFailed: 'Le téléversement a échoué. Vérifiez le fichier et la connexion, puis réessayez.',
  deleteFailed: 'La suppression a échoué. Vérifiez la connexion et réessayez.',
} satisfies Record<SpecsKey, string>

/** German copy for the standard specs section in VOS settings. */
export const specsDe = {
  title: 'Normen',
  description: 'Laden Sie die Normdokumente Ihrer Organisation hoch (Formatregeln, Anforderungen, Vorlagen). Der Agent kompiliert sie nach Ihrer Bestätigung zu einem Normpaket; Ergebnisse werden danach anhand dieser Normen statt der eingebauten Standards geprüft.',
  uploadLabel: 'Normdokumente hochladen',
  uploadHint: 'Word (.docx), Markdown oder Text, bis 20 MB pro Datei.',
  uploading: 'Wird hochgeladen…',
  uploads: 'Hochgeladene Dokumente',
  uploadsEmpty: 'Noch keine Normdokumente hochgeladen; es gelten die eingebauten Standards.',
  packs: 'Kompilierte Normpakete',
  packsEmpty: 'Noch keine kompilierten Normpakete. Bitten Sie den Agent im Chat, die hochgeladenen Dokumente zu kompilieren.',
  delete: 'Löschen',
  loading: 'Normen werden geladen…',
  failed: 'Die Normliste konnte nicht geladen werden. Öffnen Sie diesen Abschnitt erneut, um es zu versuchen.',
  uploadFailed: 'Der Upload ist fehlgeschlagen. Prüfen Sie Datei und Verbindung und versuchen Sie es erneut.',
  deleteFailed: 'Löschen fehlgeschlagen. Prüfen Sie die Verbindung und versuchen Sie es erneut.',
} satisfies Record<SpecsKey, string>

/** Russian copy for the standard specs section in VOS settings. */
export const specsRu = {
  title: 'Регламенты',
  description: 'Загрузите нормативные документы вашей организации (правила оформления, требования, шаблоны). Agent скомпилирует их в пакет регламентов после вашего подтверждения; затем результаты проверяются по этим регламентам вместо встроенных значений по умолчанию.',
  uploadLabel: 'Загрузить нормативные документы',
  uploadHint: 'Word (.docx), Markdown или текст, до 20 МБ на файл.',
  uploading: 'Загрузка…',
  uploads: 'Загруженные документы',
  uploadsEmpty: 'Нормативные документы ещё не загружены; действуют встроенные значения по умолчанию.',
  packs: 'Скомпилированные пакеты регламентов',
  packsEmpty: 'Скомпилированных пакетов регламентов ещё нет. Попросите Agent в чате скомпилировать загруженные документы.',
  delete: 'Удалить',
  loading: 'Загрузка регламентов…',
  failed: 'Не удалось загрузить список регламентов. Откройте этот раздел снова, чтобы повторить попытку.',
  uploadFailed: 'Не удалось загрузить файл. Проверьте файл и соединение и повторите попытку.',
  deleteFailed: 'Не удалось удалить. Проверьте соединение и повторите попытку.',
} satisfies Record<SpecsKey, string>

/** Portuguese copy for the standard specs section in VOS settings. */
export const specsPt = {
  title: 'Normas',
  description: 'Envie os documentos normativos da sua organização (regras de formato, requisitos, modelos). O Agent compila-os em um pacote de normas após sua confirmação; os entregáveis passam a ser verificados por essas normas em vez dos padrões internos.',
  uploadLabel: 'Enviar documentos normativos',
  uploadHint: 'Word (.docx), Markdown ou texto, até 20 MB por arquivo.',
  uploading: 'Enviando…',
  uploads: 'Documentos enviados',
  uploadsEmpty: 'Nenhum documento normativo enviado ainda; os padrões internos estão em uso.',
  packs: 'Pacotes de normas compilados',
  packsEmpty: 'Nenhum pacote de normas compilado ainda. Peça ao Agent no chat para compilar os documentos enviados.',
  delete: 'Excluir',
  loading: 'Carregando normas…',
  failed: 'Não foi possível carregar a lista de normas. Reabra esta seção para tentar novamente.',
  uploadFailed: 'O envio falhou. Verifique o arquivo e a conexão e tente novamente.',
  deleteFailed: 'A exclusão falhou. Verifique a conexão e tente novamente.',
} satisfies Record<SpecsKey, string>
