/** What the bundlers said since the last `take`: every file whose code went into a built one, and every built file. */
let inputs = new Set(), outputs = new Set()
export const note = (more) => { for (const file of more.inputs) inputs.add(file); for (const file of more.outputs) outputs.add(file) }
export function take() { const all = { inputs: [...inputs], outputs: [...outputs] }; inputs = new Set(); outputs = new Set(); return all }
