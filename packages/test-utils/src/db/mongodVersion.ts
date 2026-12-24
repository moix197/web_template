/**
 * mongod binary every suite runs against. mongodb-memory-server 12 defaults to
 * 8.x; pinning the 7.0 line keeps tests on production's server major
 * (`mongo:7.0` in docker-compose) and reuses the already-cached binary.
 */
export const TEST_MONGOD_VERSION = "7.0.24";
