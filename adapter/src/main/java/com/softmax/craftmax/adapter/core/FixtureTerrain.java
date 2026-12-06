package com.softmax.craftmax.adapter.core;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.IOException;
import java.nio.channels.FileChannel;
import java.nio.file.*;
import java.util.*;
import java.util.function.Supplier;

/** Single-use, single-host reference-world continuity. NOT a mesh/world protocol.
 * The operator creates a fresh file before either server starts. A JVM restart,
 * uncertain write or changed preimage invalidates the entire disposable run.
 * Lock order: terrain alone, then release before any mesh registry operation.
 */
public final class FixtureTerrain {
    public record Cell(int x, int y, int z) {}
    public interface Port {
        String block(Cell cell);
        void clear(Cell cell); // shadow only: no items, task, result or progress
    }
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final int MAX_BYTES = 262144;
    private final Path file, lock;
    private final String server, peer, fixture;
    private final Set<Cell> mask;
    private boolean failed;
    private boolean accessing;
    private JsonNode history;
    private Integer localAck, peerAck;

    public FixtureTerrain(Path file, String server, String peer) {
        this.file = file.toAbsolutePath();
        lock = this.file.resolveSibling(this.file.getFileName() + ".lock");
        this.server = server; this.peer = peer;
        ObjectNode root = access(r -> r.deepCopy());
        fixture = root.path("fixture").asText();
        mask = cells(root.path("cells"));
        access(r -> {
            if (r.path("started").path(server).asBoolean()) throw new IllegalStateException("fixture cannot restart");
            ((ObjectNode)r.get("started")).put(server, true);
            return null;
        });
    }
    private static Cell cell(JsonNode n) {
        if (!n.isArray() || n.size()!=3) throw new IllegalStateException("invalid cell");
        for (var v:n) if (!v.isIntegralNumber() || !v.canConvertToInt()) throw new IllegalStateException("invalid coordinate");
        Cell c = new Cell(n.get(0).intValue(),n.get(1).intValue(),n.get(2).intValue());
        if (Math.abs((long)c.x())>30000000 || Math.abs((long)c.z())>30000000 || c.y() < -64 || c.y() > 319)
            throw new IllegalStateException("cell outside reference world");
        return c;
    }
    private static Set<Cell> cells(JsonNode n) {
        if (!n.isArray() || n.isEmpty() || n.size()>256) throw new IllegalStateException("invalid mask");
        Set<Cell> result = new HashSet<>();
        for (var c:n) if (!result.add(cell(c))) throw new IllegalStateException("duplicate mask cell");
        return Set.copyOf(result);
    }
    private void validate(ObjectNode r) {
        if (!r.path("version").isInt() || r.path("version").intValue()!=1 || !r.path("fixture").isTextual()
            || !r.path("fixture").asText().matches("[a-zA-Z0-9-]{1,80}")) throw new IllegalStateException("invalid fixture");
        if (fixture!=null && !fixture.equals(r.path("fixture").asText())) throw new IllegalStateException("fixture changed");
        var servers=r.path("servers");
        if (!servers.isArray() || servers.size()!=2 || !servers.get(0).isTextual() || !servers.get(1).isTextual()
            || server.equals(peer) || !Set.of(server,peer).equals(new HashSet<>(List.of(servers.get(0).asText(),servers.get(1).asText()))))
            throw new IllegalStateException("wrong fixture servers");
        Set<Cell> allowed=cells(r.path("cells"));
        if (mask!=null && !mask.equals(allowed)) throw new IllegalStateException("mask changed");
        if (!r.path("poison").isBoolean() || r.path("poison").asBoolean()) throw new IllegalStateException("poisoned fixture");
        var rows=r.path("rows");
        if (!rows.isArray() || rows.size()>allowed.size()) throw new IllegalStateException("invalid rows");
        for (String key:List.of("started","ack")) {
            if (!(r.get(key) instanceof ObjectNode n) || n.size()!=2 || !n.has(server) || !n.has(peer)) throw new IllegalStateException("invalid journal state");
        }
        for (String s:List.of(server,peer)) {
            if (!r.path("started").path(s).isBoolean() || !r.path("ack").path(s).isInt()
                || r.path("ack").path(s).intValue()<0 || r.path("ack").path(s).intValue()>rows.size()) throw new IllegalStateException("invalid acknowledgment");
        }
        Set<Cell> done=new HashSet<>(); Set<String> ids=new HashSet<>(); String body=null;
        for (int i=0;i<rows.size();i++) {
            var row=rows.get(i);
            if (!row.path("seq").isInt() || row.path("seq").intValue()!=i+1 || !row.path("source").isTextual()
                || !List.of(server,peer).contains(row.path("source").asText()) || !row.path("body").isTextual()
                || !row.path("body").asText().matches("h_[a-zA-Z0-9_-]{1,100}") || !row.path("id").isTextual()
                || row.path("id").asText().isEmpty() || row.path("id").asText().length()>128
                || !ids.add(row.path("id").asText())) throw new IllegalStateException("invalid terrain record");
            if (body!=null && !body.equals(row.path("body").asText())) throw new IllegalStateException("multiple fixture bodies");
            body=row.path("body").asText(); Cell c=cell(row.path("cell"));
            if (!allowed.contains(c) || !done.add(c)) throw new IllegalStateException("repeated/unapproved excavation");
            if (r.path("ack").path(row.path("source").asText()).intValue()<i+1) throw new IllegalStateException("unacknowledged source commit");
        }
    }
    private void save(ObjectNode root) throws IOException {
        Path tmp=Files.createTempFile(file.getParent(),"terrain-",".tmp");
        try {
            Files.writeString(tmp,JSON.writeValueAsString(root));
            try(var out=FileChannel.open(tmp,StandardOpenOption.WRITE)){out.force(true);}
            Files.move(tmp,file,StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);
            try(var dir=FileChannel.open(file.getParent(),StandardOpenOption.READ)){dir.force(true);}
        } finally {Files.deleteIfExists(tmp);}
    }
    private synchronized <T> T access(java.util.function.Function<ObjectNode,T> operation) {
        if (failed) throw new IllegalStateException("fixture terrain permanently unavailable");
        if (accessing) {failed=true;throw new IllegalStateException("reentrant fixture mutation is forbidden");}
        accessing=true;
        ObjectNode root=null;
        try(var channel=FileChannel.open(lock,StandardOpenOption.CREATE,StandardOpenOption.WRITE);var held=channel.lock()) {
            try {
                if (Files.size(file)>MAX_BYTES) throw new IOException("oversize terrain journal");
                var parsed=JSON.readTree(Files.readString(file));
                if (!(parsed instanceof ObjectNode)) throw new IOException("invalid terrain journal");
                root=(ObjectNode)parsed; validate(root);
                if (history!=null) {
                    var rows=root.path("rows");
                    if (rows.size()<history.size()) throw new IllegalStateException("terrain history truncated");
                    for(int i=0;i<history.size();i++) if (!history.get(i).equals(rows.get(i))) throw new IllegalStateException("terrain history rewritten");
                    if (localAck!=root.path("ack").path(server).intValue() || peerAck>root.path("ack").path(peer).intValue())
                        throw new IllegalStateException("unexplained terrain acknowledgment");
                }
                ObjectNode before=root.deepCopy();
                T result=operation.apply(root);
                if(failed) throw new IllegalStateException("reentrant fixture uncertainty");
                validate(root); if (!before.equals(root)) save(root);
                history=root.path("rows").deepCopy();localAck=root.path("ack").path(server).intValue();peerAck=root.path("ack").path(peer).intValue();return result;
            } catch (Exception e) {
                failed=true;
                if (root!=null) {root.put("poison",true);try {save(root);} catch(Exception ignored) { /* local latch is unconditional */ }}
                throw new IllegalStateException("fixture terrain poisoned; discard this run",e);
            }
        } catch (IOException | java.nio.channels.OverlappingFileLockException e) {failed=true;throw new IllegalStateException("fixture terrain unavailable; discard this run",e);}
        finally {accessing=false;}
    }
    private int sync(ObjectNode root, Port port) {
        var rows=root.withArray("rows"); int ack=root.path("ack").path(server).asInt();
        for(int i=0;i<ack;i++) if (!"minecraft:air".equals(port.block(cell(rows.get(i).get("cell")))))
            throw new IllegalStateException("acknowledged terrain changed");
        for(int i=ack;i<rows.size();i++) {
            var row=rows.get(i); Cell c=cell(row.get("cell"));
            if (server.equals(row.path("source").asText())) throw new IllegalStateException("lost local acknowledgment");
            if (!"minecraft:dirt".equals(port.block(c))) throw new IllegalStateException("shadow preimage changed");
            port.clear(c);
            if (!"minecraft:air".equals(port.block(c))) throw new IllegalStateException("shadow application failed");
            ((ObjectNode)root.get("ack")).put(server,i+1);
        }
        return rows.size();
    }
    public int synchronize(Port port) { return access(r -> sync(r,port)); }
    public String fixture() {return fixture;}
    /** Called with no mesh lock held. The captured prefix binds the private transfer. */
    public int watermark(Port port) {return synchronize(port);}
    public void requirePrefix(String identity, int prefix, Port port) {
        access(r -> {
            int tail=sync(r,port);
            if (!fixture.equals(identity) || prefix<0 || prefix>tail || r.path("ack").path(server).asInt()<prefix)
                throw new IllegalStateException("invalid transfer terrain prefix");
            return null;
        });
    }
    /** Serialize reconciliation, uniqueness check, REAL mutation and publication.
     * An exception after physical commit is uncertainty, never a synthetic success.
     */
    public Result commit(Action action, Port port, Supplier<Result> mutation) {
        return access(r -> {
            sync(r,port);
            if (!action.op().equals("mc.dig") || !"minecraft:dirt".equals(action.args().get("expectedBlock")))
                throw new IllegalStateException("only ordinary exact dirt digs are supported");
            Cell c=new Cell(((Number)action.args().get("x")).intValue(),((Number)action.args().get("y")).intValue(),((Number)action.args().get("z")).intValue());
            var rows=r.withArray("rows");
            if (!mask.contains(c) || !"minecraft:dirt".equals(port.block(c))) throw new IllegalStateException("unapproved source preimage");
            for(var row:rows) if (cell(row.get("cell")).equals(c) || row.path("id").asText().equals(action.id()) || !row.path("body").asText().equals(action.body()))
                throw new IllegalStateException("duplicate extraction/body");
            Result result=mutation.get();
            if (!"done".equals(result.status()) || !"broken".equals(result.code())) {
                if (!"minecraft:dirt".equals(port.block(c))) throw new IllegalStateException("failed mutation changed terrain");
                return result;
            }
            if (!"minecraft:air".equals(port.block(c))) throw new IllegalStateException("successful mutation did not clear terrain");
            ObjectNode row=JSON.createObjectNode().put("seq",rows.size()+1).put("source",server).put("body",action.body()).put("id",action.id());
            row.putArray("cell").add(c.x()).add(c.y()).add(c.z());rows.add(row);
            ((ObjectNode)r.get("ack")).put(server,rows.size());return result;
        });
    }
}
