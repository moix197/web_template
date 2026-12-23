// Gmail only: the `googleapis` root loads every Google API (about 95 MB of memory
// and 0.7 s per server start, 40 MB in the Docker image).
export { gmail } from "googleapis/build/src/apis/gmail/index.js";
