// The parts of the ad blocker that read conditions in filter lists.
import { evaluatePreprocessor as evaluate } from '@ghostery/adblocker'

export class Env extends Map {}
export function evaluatePreprocessor(condition, env) { try { return Boolean(evaluate(condition, env)) } catch { return false } }
