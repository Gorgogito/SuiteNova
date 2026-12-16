import type { BaseDb } from './db';

/** What the database does when it opens (Access's «Opciones de la base de datos actual»). */
export interface StartupOptions {
  /** Form that opens first. */
  form?: string;
  /** Name shown in the window title instead of the file name. */
  title?: string;
  /** Show the navigation pane (default yes). */
  showNav?: boolean;
  /** Do not run the startup (form and AutoExec macro) when this is false. */
  enabled?: boolean;
}

/** The macro that runs by itself when the database opens. */
export const AUTOEXEC = 'AutoExec';

export function getStartup(db: BaseDb): StartupOptions {
  return db.getObject<StartupOptions>('startup', 'options') ?? {};
}
export function setStartup(db: BaseDb, o: StartupOptions): void {
  const clean: StartupOptions = {
    ...(o.form ? { form: o.form } : {}),
    ...(o.title?.trim() ? { title: o.title.trim() } : {}),
    ...(o.showNav === false ? { showNav: false } : {}),
    ...(o.enabled === false ? { enabled: false } : {}),
  };
  if (Object.keys(clean).length) db.saveObject('startup', 'options', clean);
  else db.deleteObject('startup', 'options');
}
export function autoExecName(db: BaseDb): string | null {
  return db.objects('macro').find((n) => n.toLowerCase() === AUTOEXEC.toLowerCase()) ?? null;
}
/** Problems of the startup options against the database. */
export function validateStartup(db: BaseDb, o: StartupOptions): string[] {
  const out: string[] = [];
  if (o.form && !db.objects('form').some((n) => n === o.form)) out.push(`El formulario de inicio «${o.form}» no existe.`);
  if ((o.title ?? '').length > 80) out.push('El título es demasiado largo (80 caracteres como máximo).');
  if (o.showNav === false && !o.form && !autoExecName(db)) out.push('Sin panel de navegación y sin formulario de inicio no habría por dónde abrir los objetos (se puede volver a mostrar con F11).');
  return out;
}
