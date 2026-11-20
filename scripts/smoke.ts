import { approvedSmokeOrigin, checkSmokePages } from "./smoke-check";

const origin = approvedSmokeOrigin(process.env);
for (const result of await checkSmokePages(origin)) console.log(result);
