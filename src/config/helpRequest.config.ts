import { readNumber } from "./env.ts";

// How many help requests one account may have open at once (project-spec C8;
// 5, as decided with the user). Finished, refused and cancelled ones do not count.
export const MAX_OPEN_REQUESTS_PER_USER = readNumber("MAX_OPEN_REQUESTS_PER_USER", 5);
