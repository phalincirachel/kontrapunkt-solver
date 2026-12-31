/**
 * The rule checker as the searches see it: `sparing`, without the freedoms that the rules grant only as seldom as
 * possible (SPARED in validator.js). A setting may make use of them only where nothing else was found; the searches
 * then ask with `sparing: false`, like everything that is reported to the user.
 */
import { validatePiece as check } from '../validator/validator.js';

export const validatePiece = (piece, options) => check(piece, { sparing: true, ...options });
