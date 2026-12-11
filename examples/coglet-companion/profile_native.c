/* Diagnostic only: compile against the pinned, built native engine. This never
 * executes guest code or claims runtime admission/cutover qualification. */
#include "wasm_export.h"
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>

static uint64_t now_ns(void) {
    struct timespec t;
    if (clock_gettime(CLOCK_MONOTONIC, &t)) abort();
    return (uint64_t)t.tv_sec * 1000000000ULL + t.tv_nsec;
}
static uint64_t init_ns, load_ns, instance_ns, env_ns;
static bool timed_init(RuntimeInitArgs *args) {
    uint64_t t = now_ns();
    bool ok = wasm_runtime_full_init(args);
    init_ns += now_ns() - t;
    return ok;
}
static wasm_module_t timed_load(uint8_t *bytes, uint32_t len, char *error, uint32_t cap) {
    uint64_t t = now_ns();
    wasm_module_t m = wasm_runtime_load(bytes, len, error, cap);
    load_ns += now_ns() - t;
    return m;
}
static wasm_module_inst_t timed_instantiate(wasm_module_t m,
    const struct InstantiationArgs2 *args, char *error, uint32_t cap) {
    uint64_t t = now_ns();
    wasm_module_inst_t i = wasm_runtime_instantiate_ex2(m, args, error, cap);
    instance_ns += now_ns() - t;
    return i;
}
static wasm_exec_env_t timed_env(wasm_module_inst_t i, uint32_t stack) {
    uint64_t t = now_ns();
    wasm_exec_env_t e = wasm_runtime_create_exec_env(i, stack);
    env_ns += now_ns() - t;
    return e;
}
/* Include the actual pinned bridge unchanged, wrapping only phase calls. */
#define wasm_runtime_full_init timed_init
#define wasm_runtime_load timed_load
#define wasm_runtime_instantiate_ex2 timed_instantiate
#define wasm_runtime_create_exec_env timed_env
#include "bridge.c"

uint32_t ce_host_call(void *state, const char *module, const char *name,
                     uint64_t *args, uint32_t argc) {
    (void)state; (void)module; (void)name; (void)args; (void)argc;
    fprintf(stderr, "unexpected guest execution in setup-only probe\n");
    abort();
}
static uint8_t *read_bytes(const char *path, uint32_t *len) {
    FILE *f = fopen(path, "rb");
    if (!f || fseek(f, 0, SEEK_END)) abort();
    long size = ftell(f);
    if (size <= 0 || size > 16 * 1024 * 1024 || fseek(f, 0, SEEK_SET)) abort();
    uint8_t *b = malloc(size);
    if (!b || fread(b, 1, size, f) != (size_t)size || fclose(f)) abort();
    *len = (uint32_t)size;
    return b;
}
int main(int argc, char **argv) {
    if (argc != 3) return 2;
    uint32_t lengths[2];
    uint8_t *bytes[2] = {read_bytes(argv[1], &lengths[0]), read_bytes(argv[2], &lengths[1])};
    const unsigned guests[] = {0, 0, 1, 0};
    const char *labels[] = {"cold", "same_lease", "other_guest", "return_guest"};
    for (unsigned trial = 0; trial < 4; trial++) {
        unsigned g = guests[trial];
        init_ns = load_ns = instance_ns = env_ns = 0;
        uint64_t begin = now_ns();
        Context *c = ce_create(g + 1, bytes[g], lengths[g], 32 * 1024 * 1024, 65536, 256, 0);
        uint64_t total = now_ns() - begin;
        printf("{\"phase\":\"%s\",\"ok\":%s,\"total_us\":%llu,\"init_us\":%llu,\"load_us\":%llu,\"instantiate_us\":%llu,\"exec_env_us\":%llu,\"other_us\":%llu}\n",
            labels[trial], c ? "true" : "false",
            (unsigned long long)(total / 1000), (unsigned long long)(init_ns / 1000),
            (unsigned long long)(load_ns / 1000), (unsigned long long)(instance_ns / 1000),
            (unsigned long long)(env_ns / 1000),
            (unsigned long long)((total - init_ns - load_ns - instance_ns - env_ns) / 1000));
        if (!c) return 1;
        ce_destroy(c);
    }
    ce_release_owner(ce_owner_id());
    free(bytes[0]); free(bytes[1]);
    return 0;
}
