/** Whether this can be the ID of a session or a run. IDs come from names of files and from Claude Code, and become names of files here, so none may lead to another folder. A teammate's can hold an `@`. */
export const isId = (v: unknown): v is string => typeof v === 'string' && /^[\w-][\w.@-]{0,199}$/.test(v)
