package com.softmax.craftmax.adapter.paper;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.softmax.craftmax.adapter.core.Action;
import com.softmax.craftmax.adapter.core.Result;
import com.softmax.craftmax.adapter.core.BuildPreview.*;
import java.util.*;
import java.util.function.Consumer;
import org.bukkit.*;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.entity.*;
import org.junit.jupiter.api.*;

/** Real ghost command/approval path; only the Paper platform is mocked. */
class GhostPreviewsSupportTest {
    private final Map<Pos,Material> terrain = new HashMap<>();
    private final List<BlockDisplay> displays = new ArrayList<>();
    private final Pos source = new Pos(-6,78,7);
    private final List<Cell> cells = List.of(new Cell(0,78,0,"minecraft:oak_planks"),
            new Cell(1,78,0,"minecraft:oak_planks"));
    private final Map<String,Object> context = new HashMap<>();
    private final Set<Pos> unclaimed = new HashSet<>();
    private Player owner;
    private World world;
    private GhostPreviews previews;

    @BeforeEach @SuppressWarnings("unchecked") void setup() {
        PaperAttributes.initialize();
        // Paper 1.21 material predicates delegate to its native block registry.
        // Supply only platform facts; the readiness/approval implementation stays real.
        for (Material material : List.of(Material.AIR,Material.WATER,Material.STONE,Material.OAK_PLANKS,Material.CHEST)) {
            var type = mock(org.bukkit.block.BlockType.class);
            when(type.isAir()).thenReturn(material==Material.AIR);
            when(type.isSolid()).thenReturn(material!=Material.AIR&&material!=Material.WATER);
            when(Registry.BLOCK.get(material.getKey())).thenReturn(type);
        }
        AdapterPlugin plugin = mock(AdapterPlugin.class);
        var config = new YamlConfiguration();
        config.set("preview.lifetime-ms", 10_000);
        when(plugin.getConfig()).thenReturn(config);
        world = mock(World.class);
        when(world.getUID()).thenReturn(UUID.randomUUID());
        when(world.getMinHeight()).thenReturn(-64);
        when(world.getMaxHeight()).thenReturn(320);
        when(world.isChunkLoaded(anyInt(),anyInt())).thenReturn(true);
        when(world.getBlockAt(anyInt(),anyInt(),anyInt())).thenAnswer(call -> {
            var p = new Pos(call.getArgument(0),call.getArgument(1),call.getArgument(2));
            var block = mock(org.bukkit.block.Block.class);
            when(block.getType()).thenReturn(material(p));
            return block;
        });
        when(world.spawn(any(Location.class),eq(BlockDisplay.class),any(Consumer.class))).thenAnswer(call -> {
            BlockDisplay display = mock(BlockDisplay.class);
            displays.add(display);
            return display;
        });
        owner = mock(Player.class);
        when(owner.getEyeLocation()).thenReturn(new Location(world,0,80,-4));
        when(owner.getUniqueId()).thenReturn(UUID.randomUUID());
        var binding = new Binding("body",owner.getUniqueId().toString(),"session","claim");
        var host = new GhostPreviews.Host(binding,owner,world,"stop",context,p -> !unclaimed.contains(Objects.requireNonNull(p)));
        previews = new GhostPreviews(plugin,body -> host);
        terrain.put(new Pos(0,77,0),Material.STONE);
        terrain.put(source,Material.CHEST);
    }

    private Material material(Pos p) { return terrain.getOrDefault(p,Material.AIR); }
    private Result act(Map<String,Object> args) {
        return previews.act(new Action(UUID.randomUUID().toString(),"mc.preview","body",10,args));
    }
    @SuppressWarnings("unchecked") private Map<String,Object> preview(Map<String,Object> args) {
        Result result = act(args);
        assertEquals("done",result.status(),result.toString());
        return (Map<String,Object>)result.evidence().get("preview");
    }
    private Map<String,Object> show() {
        return preview(Map.of("op","show","source",Map.of("x",source.x(),"y",source.y(),"z",source.z()),
                "revision","support-v1","placements",cells.stream().map(c -> Map.of(
                        "x",c.x(),"y",c.y(),"z",c.z(),"block",c.block())).toList()));
    }
    private Map<String,Object> sourceLessArgs() {
        return Map.of("op","show","revision","support-v1","placements",cells.stream().map(c -> Map.of(
                "x",c.x(),"y",c.y(),"z",c.z(),"block",c.block())).toList());
    }
    private Map<String,Object> consume(Map<String,Object> p) {
        command(p,"confirm");var grant=status();
        return preview(Map.of("op","consume","approval",grant.get("approval"),"digest",grant.get("digest")));
    }
    private void command(Map<String,Object> p,String... edit) {
        var args = new ArrayList<>(List.of("preview",(String)p.get("id")));
        args.addAll(List.of(edit));
        assertTrue(previews.command(owner,args.toArray(String[]::new)));
    }
    private Map<String,Object> status() { return preview(Map.of("op","status")); }

    @Test void sourceOmissionRequiresTrustedLiveCreativeCapability() {
        assertEquals("invalid_region",act(sourceLessArgs()).code());
        assertEquals("invalid_region",act(Map.of("op","begin","revision","r","count",2)).code());
        context.put("creative","true");
        assertEquals("invalid_region",act(sourceLessArgs()).code());
        context.put("creative",true);terrain.remove(source);
        var p=preview(sourceLessArgs());
        assertTrue(p.containsKey("source"));assertNull(p.get("source"));
        assertEquals("85b0238ab5de99697652d792369a8d2f046ceffd22af9c133d3f8b46e4d7c01e",p.get("digest"));
        assertEquals("authority_revoked",act(Map.of("op","consume","approval","forged","digest",p.get("digest"))).code());
        var lease=consume(p);assertNull(lease.get("source"));
        String id=(String)lease.get("lease");
        assertTrue(previews.valid("body",id));
        for(String op:List.of("mc.take","mc.store","mc.view_container")) {
            assertFalse(previews.permits(new Action("chest",op,"body",10,
                    Map.of("x",0,"y",78,"z",0,"item","minecraft:oak_planks","count",1),Map.of(),id)));
        }
        assertTrue(previews.permits(new Action("place","mc.place","body",10,
                Map.of("x",0,"y",78,"z",0,"block","minecraft:oak_planks"),Map.of(),id)));
        context.put("creative",false);
        assertFalse(previews.valid("body",id));
        assertEquals("authority_revoked",act(Map.of("op","check","lease",id,"digest",lease.get("digest"))).code());
    }

    @Test void creativeSourceBearingDigestIsUnchangedButNoChestIsRequired() {
        context.put("creative",true);terrain.remove(source);
        var p=show();
        assertEquals("fc3d2d48944a5cfd4023eb9af333ef6d859bf8fb957e686981cad746d18b302f",p.get("digest"));
        assertEquals(Map.of("x",-6,"y",78,"z",7),consume(p).get("source"));
    }

    @Test void creativeStillRequiresClaimAndFreshWorldSupport() {
        context.put("creative",true);terrain.remove(source);
        unclaimed.add(cells.getFirst().pos());
        assertEquals("invalid_region",act(sourceLessArgs()).code());
        unclaimed.clear();terrain.clear();
        var p=preview(sourceLessArgs());command(p,"confirm");
        assertEquals("draft",status().get("state"));
        terrain.put(new Pos(0,77,0),Material.STONE);command(p,"confirm");var grant=status();
        terrain.clear();
        assertEquals("no_support",act(Map.of("op","consume","approval",grant.get("approval"),"digest",grant.get("digest"))).code());
    }

    @Test void sourceLessEditsRevokeApprovalAndRemainNullable() {
        context.put("creative",true);
        var p=preview(sourceLessArgs());command(p,"confirm");
        command(p,"move","0","1","0");
        p=status();assertEquals("draft",p.get("state"));assertNull(p.get("source"));
        command(p,"rotate","1");p=status();assertNull(p.get("source"));
        command(p,"scale","2");p=status();assertEquals(16,p.get("count"));assertNull(p.get("source"));
    }

    @Test void sourceLessUploadRetainsNullThroughAppendCommitAndRejectsCapabilityLoss() {
        context.put("creative",true);
        var u=preview(Map.of("op","begin","revision","support-v1","count",2));
        assertTrue(u.containsKey("source"));assertNull(u.get("source"));assertTrue(displays.isEmpty());
        var placements=sourceLessArgs().get("placements");
        var appended=preview(Map.of("op","append","upload",u.get("upload"),"offset",0,"placements",placements));
        assertNull(appended.get("source"));assertTrue(displays.isEmpty());
        var p=preview(Map.of("op","commit","upload",u.get("upload")));
        assertNull(p.get("source"));
        assertEquals("85b0238ab5de99697652d792369a8d2f046ceffd22af9c133d3f8b46e4d7c01e",p.get("digest"));
        consume(p);previews.cancel("body");
        u=preview(Map.of("op","begin","revision","r","count",2));
        context.clear();
        assertEquals("invalid_region",act(Map.of("op","append","upload",u.get("upload"),"offset",0,"placements",placements)).code());
        previews.tick();assertEquals("authority_revoked",act(Map.of("op","status")).code());
    }

    @Test void sourceLessOrderIsBottomUpNearestFirstFromZeroWithDeterministicTies() {
        context.put("creative",true);
        List<Map<String,Object>> input=List.of(
                Map.of("x",0,"y",79,"z",0,"block","minecraft:stone"),
                Map.of("x",2,"y",78,"z",0,"block","minecraft:stone"),
                Map.of("x",0,"y",78,"z",2,"block","minecraft:stone"),
                Map.of("x",-2,"y",78,"z",0,"block","minecraft:stone"),
                Map.of("x",0,"y",78,"z",-2,"block","minecraft:stone"));
        var p=preview(Map.of("op","show","revision","order","placements",input));
        assertEquals(List.of(input.get(3),input.get(4),input.get(1),input.get(2),input.get(0)),p.get("cells"));
    }

    @Test void scopedCancellationAfterNativeStopProvesAbsenceAndPreservesSuccessor() {
        var first = show();command(first,"confirm");var grant = status();
        previews.stopDraft("body");
        assertEquals("cancelled",preview(Map.of("op","cancel","approval",grant.get("approval"))).get("state"));
        var next = show();command(next,"confirm");var successor = status();
        assertEquals("cancelled",preview(Map.of("op","cancel","approval",grant.get("approval"))).get("state"));
        assertSamePreview(successor,status());
        var lease = preview(Map.of("op","consume","approval",successor.get("approval"),"digest",successor.get("digest")));
        previews.cancel("body");
        assertEquals("cancelled",preview(Map.of("op","cancel","lease",lease.get("lease"))).get("state"));
        var third = show();
        assertEquals("cancelled",preview(Map.of("op","cancel","lease",lease.get("lease"))).get("state"));
        assertSamePreview(third,status());
        var upload = preview(Map.of("op","begin","source",Map.of("x",-6,"y",78,"z",7),"revision","upload","count",1));
        previews.stopDraft("body");show();var before = status();
        assertEquals("cancelled",preview(Map.of("op","cancel","upload",upload.get("upload"))).get("state"));
        assertSamePreview(before,status());
    }

    private void assertSamePreview(Map<String,Object> expected, Map<String,Object> actual) {
        var left=new HashMap<>(expected);var right=new HashMap<>(actual);
        long first=((Number)left.remove("expires_at")).longValue();
        long second=((Number)right.remove("expires_at")).longValue();
        assertEquals(left,right,"all custody fields remain exact");
        assertTrue(Math.abs(first-second)<=100,"epoch projection tolerates clock sampling jitter");
    }

    @Test void exactDraftCancellationUsesNativeIdentityAndMetadata() {
        long before = System.currentTimeMillis();
        var first = show();
        long expires = ((Number)first.get("expires_at")).longValue();
        assertTrue(expires >= before + 10_000 - 2 && expires <= System.currentTimeMillis() + 10_000 + 2);
        assertEquals("stop",first.get("owner_stop_epoch"));
        assertEquals(Map.of("min",Map.of("x",0,"y",78,"z",0),"max",Map.of("x",1,"y",78,"z",0)), first.get("bbox"));
        var exact = new HashMap<String,Object>(Map.of("op","cancel","preview_id",first.get("id"),
                "digest",first.get("digest"),"owner_stop_epoch","stop"));
        var successor = show();
        assertEquals("authority_revoked",act(exact).code(),"same digest is insufficient");
        exact.put("preview_id",successor.get("id"));
        exact.put("digest","0".repeat(64));
        assertEquals("authority_revoked",act(exact).code());
        exact.put("digest",successor.get("digest"));
        exact.put("owner_stop_epoch","old-stop");
        assertEquals("authority_revoked",act(exact).code());
        assertSamePreview(successor,status());
        exact.put("owner_stop_epoch","stop");
        assertEquals("cancelled",preview(exact).get("state"));
        assertEquals("authority_revoked",act(Map.of("op","status")).code());

        var later = show();
        exact.put("preview_id",later.get("id"));
        var lease = consume(later);
        assertEquals("authority_revoked",act(exact).code());
        assertSamePreview(lease,status());
    }

    @Test void confirmedDraftRejectsUnscopedCancelAndReplacementButKeepsOwnerControl() {
        var p=show();command(p,"confirm");var grant=status();
        assertEquals("authority_revoked",act(Map.of("op","cancel")).code());
        assertThrows(AssertionError.class,this::show);
        assertEquals("authority_revoked",act(Map.of("op","begin","source",Map.of("x",-6,"y",78,"z",7),"revision","replacement","count",1)).code());
        assertSamePreview(grant,status());
        command(p,"cancel");assertEquals("draft",show().get("state"));
    }

    @Test void invalidOrRemovedSourceCannotGrantOrConsumeApproval() {
        terrain.remove(source);var p=show();command(p,"confirm");
        assertEquals("draft",status().get("state"));
        terrain.put(source,Material.CHEST);command(p,"confirm");var grant=status();
        terrain.remove(source);
        assertEquals("invalid_region",act(Map.of("op","consume","approval",grant.get("approval"),"digest",grant.get("digest"))).code());
        assertFalse(status().containsKey("lease"));
    }

    @Test void movedSupportedDraftStaysVisibleWithoutApprovalOrLease() {
        var supported = show();
        command(supported,"confirm");
        var oldGrant = status();
        assertEquals("confirmed",oldGrant.get("state"));
        command(supported,"move","0","4","0");
        var floating = status();
        assertNotEquals(supported.get("id"),floating.get("id"));
        assertEquals("draft",floating.get("state"));
        command(floating,"confirm");
        verify(owner).sendMessage(contains("unsupported draft"));
        assertEquals("draft",status().get("state"));
        assertFalse(status().containsKey("approval"));
        var denied = act(Map.of("op","consume","approval",oldGrant.get("approval"),"digest",floating.get("digest")));
        assertEquals("authority_revoked",denied.code());
        assertEquals("draft",status().get("state"));
        assertEquals(4,displays.size());
        for (BlockDisplay display : displays.subList(2,4)) verify(display,never()).remove();
    }

    @Test void leasedWithdrawalsStayWithinMaterialBillAndOnlyActualReturnsRestoreBudget() {
        var p=show();command(p,"confirm");var grant=status();
        var lease=preview(Map.of("op","consume","approval",grant.get("approval"),"digest",grant.get("digest")));
        String id=(String)lease.get("lease");
        java.util.function.BiFunction<String,Integer,Action> take=(item,n)->new Action(UUID.randomUUID().toString(),"mc.take","body",10,
                Map.of("x",source.x(),"y",source.y(),"z",source.z(),"item",item,"count",n),Map.of(),id);
        clearInvocations(world);var before=new HashMap<>(terrain);
        assertFalse(previews.permits(take.apply("minecraft:diamond",1)));
        assertFalse(previews.permits(take.apply("minecraft:oak_planks",3)));
        assertEquals(before,terrain);verify(world,never()).getBlockAt(anyInt(),anyInt(),anyInt());
        var allowed=take.apply("minecraft:oak_planks",2);assertTrue(previews.permits(allowed));
        previews.settled(allowed,Result.rejected("no_item","empty"));assertTrue(previews.permits(allowed));
        previews.settled(allowed,new Result("done","taken","",Map.of("item","minecraft:oak_planks","count",1)));
        assertFalse(previews.permits(allowed));assertTrue(previews.permits(take.apply("minecraft:oak_planks",1)));
        var store=new Action("unload","mc.store","body",10,allowed.args(),Map.of(),id);
        assertTrue(previews.permits(store),"unload is available even at the withdrawal cap");
        previews.settled(store,new Result("done","stored","",Map.of("item","minecraft:oak_planks","count",64)));
        assertTrue(previews.permits(allowed));assertFalse(previews.permits(take.apply("minecraft:oak_planks",3)),"pre-existing unload cannot mint extra credit");
        previews.settled(allowed,new Result("done","taken","",Map.of("item","minecraft:oak_planks","count",2)));
        assertFalse(previews.permits(take.apply("minecraft:oak_planks",1)),"split/repeated takes cannot exceed total bill");
    }

    @Test void plainStopRevokesLeaseButExactInternalBarrierPreservesIt() {
        var p=show();command(p,"confirm");var grant=status();
        var lease=preview(Map.of("op","consume","approval",grant.get("approval"),"digest",grant.get("digest")));
        String id=(String)lease.get("lease");
        var internal=new Action("barrier","mc.stop","body",10,Map.of(),Map.of(),id);
        assertTrue(previews.permits(internal));previews.stop(internal);assertTrue(previews.valid("body",id));
        previews.stop(new Action("explicit","mc.stop","body",10,Map.of()));
        assertFalse(previews.valid("body",id));assertFalse(previews.permits(internal));
        var successor=show();
        assertFalse(previews.permits(internal),"old automatic Stop is rejected before runner or preview cleanup");
        assertSamePreview(successor,status());
        previews.stop(new Action("emergency","mc.stop","body",10,Map.of()));
        assertEquals("authority_revoked",act(Map.of("op","status")).code());
    }

    @Test void invalidConsentDoesNotReadTerrainAndHiddenOrUnloadedCellsAreUnknown() {
        var p=show();clearInvocations(world);
        for(boolean supported:List.of(true,false)) {
            if(!supported)terrain.clear();
            assertEquals("authority_revoked",act(Map.of("op","consume","approval","invented","digest",p.get("digest"))).code());
        }
        verify(world,never()).getBlockAt(anyInt(),anyInt(),anyInt());
        when(world.isChunkLoaded(anyInt(),anyInt())).thenReturn(false);
        assertNull(GhostPreviewSupport.visibleMaterial(owner,world,cells.getFirst().pos()));
        verify(world,never()).getBlockAt(anyInt(),anyInt(),anyInt());
        when(world.isChunkLoaded(anyInt(),anyInt())).thenReturn(true);
        var obstruction=mock(org.bukkit.block.Block.class);when(obstruction.getX()).thenReturn(99);
        when(world.rayTraceBlocks(any(Location.class),any(org.bukkit.util.Vector.class),anyDouble(),any(FluidCollisionMode.class),anyBoolean()))
                .thenReturn(new org.bukkit.util.RayTraceResult(new org.bukkit.util.Vector(),obstruction,org.bukkit.block.BlockFace.NORTH));
        assertNull(GhostPreviewSupport.visibleMaterial(owner,world,cells.getFirst().pos()));
        verify(world,never()).getBlockAt(anyInt(),anyInt(),anyInt());
    }

    @Test void unloadedCornerCrossingRefusesBeforeRayTraceOrTerrainRead() {
        when(owner.getEyeLocation()).thenReturn(new Location(world,15.8,80,16.1));
        when(world.isChunkLoaded(anyInt(),anyInt())).thenAnswer(call ->
                !((int)call.getArgument(0)==0&&(int)call.getArgument(1)==0));
        clearInvocations(world);
        assertNull(GhostPreviewSupport.visibleMaterial(owner,world,new Pos(16,80,15)));
        verify(world,never()).rayTraceBlocks(any(Location.class),any(org.bukkit.util.Vector.class),anyDouble(),any(FluidCollisionMode.class),anyBoolean());
        verify(world,never()).getBlockAt(anyInt(),anyInt(),anyInt());
    }

    @Test void freshSupportIsRequiredAgainAtConsumption() {
        var p = show();
        command(p,"confirm");
        var grant = status();
        assertTrue(grant.containsKey("approval"));
        terrain.clear();terrain.put(source,Material.CHEST);
        var denied = act(Map.of("op","consume","approval",grant.get("approval"),"digest",grant.get("digest")));
        assertEquals("no_support",denied.code());
        assertFalse(status().containsKey("lease"));
        for (BlockDisplay display : displays) verify(display,never()).remove();
    }

    @Test void internallyConnectedCellsCanConsumeFromOneActualWorldFrontier() {
        var p = show();
        command(p,"confirm");
        var grant = status();
        var lease = preview(Map.of("op","consume","approval",grant.get("approval"),"digest",grant.get("digest")));
        assertEquals("leased",lease.get("state"));
        for (BlockDisplay display : displays) verify(display).remove();
    }

    @Test void floatingCyclesAndDisconnectedComponentsCannotSeedThemselves() {
        terrain.clear();
        var square = new ArrayList<>(cells);
        square.add(new Cell(0,79,0,"minecraft:stone"));
        square.add(new Cell(1,79,0,"minecraft:stone"));
        assertFalse(GhostPreviewSupport.supported(square,this::material));
        terrain.put(new Pos(0,77,0),Material.STONE);
        assertTrue(GhostPreviewSupport.supported(square,this::material));
        square.add(new Cell(4,78,0,"minecraft:stone"));
        assertFalse(GhostPreviewSupport.supported(square,this::material));
    }

    @Test void onlySolidFaceNeighborsAndCorrectExistingCellsCount() {
        terrain.clear();
        terrain.put(new Pos(-1,77,0),Material.STONE); // Diagonal is not a placement face.
        assertFalse(GhostPreviewSupport.supported(cells,this::material));
        terrain.put(new Pos(-1,78,0),Material.WATER);
        assertFalse(GhostPreviewSupport.supported(cells,this::material));
        terrain.put(new Pos(-1,78,0),Material.STONE);
        assertTrue(GhostPreviewSupport.supported(cells,this::material));
        terrain.clear();
        terrain.put(cells.getFirst().pos(),Material.OAK_PLANKS);
        assertTrue(GhostPreviewSupport.supported(cells,this::material));
        terrain.put(cells.getFirst().pos(),Material.CHEST);
        assertFalse(GhostPreviewSupport.supported(cells,this::material));
    }
}
