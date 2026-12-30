import { clean } from './card-text.js'

/** A name from a log: clean, and with its direction kept to itself. */
export const Name = ({ of, className }: { of: string; className?: string }) => <bdi className={className}>{clean(of)}</bdi>
