package com.softmax.craftmax.adapter.core;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;

/** Local operator audit, one terminal record per fresh action (including disconnected tasks). */
public final class ActionLog {
    private final Path path;
    private final ObjectMapper json = new ObjectMapper();
    public ActionLog(Path path) throws IOException {
        this.path = path; Files.createDirectories(path.toAbsolutePath().getParent());
        if (!Files.exists(path)) Files.createFile(path);
        Files.setPosixFilePermissions(path, java.nio.file.attribute.PosixFilePermissions.fromString("rw-------"));
    }
    public void record(long at, String session, Action a, String owner, Result r) {
        Map<String,Object> row = new LinkedHashMap<>();
        row.put("at", at); row.put("session", session); row.put("id", a.id()); row.put("helper", a.body());
        row.put("owner", owner); row.put("op", a.op());
        if (!a.correlationId().isEmpty()) row.put("correlation_id", a.correlationId());
        row.put("args", a.args()); row.put("result", r);
        append(row);
    }
    /** Separate server-event rows, distinguishable from terminal action records by type. */
    public void event(Map<String,Object> row) { append(row); }
    private void append(Map<String,Object> row) {
        try { Files.writeString(path, json.writeValueAsString(row) + "\n", StandardCharsets.UTF_8, StandardOpenOption.APPEND); }
        catch (IOException e) { throw new IllegalStateException("cannot append action audit", e); }
    }
}
