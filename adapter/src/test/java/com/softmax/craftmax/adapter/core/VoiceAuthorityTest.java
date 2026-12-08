package com.softmax.craftmax.adapter.core;

import java.util.UUID;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class VoiceAuthorityTest {
    final UUID owner=UUID.randomUUID(), other=UUID.randomUUID();
    VoiceAuthority.Context context(UUID player,UUID owned,boolean auth,boolean adult,boolean host,boolean available) {
        return new VoiceAuthority.Context(player,owned,"h_one",auth,adult,host,available);
    }
    VoiceAuthority.Context good(){return context(owner,owner,true,true,true,true);}
    @Test void authenticatedUuidOwnershipAndAllPoliciesAreMandatory() {
        var a=new VoiceAuthority();
        for(var c: new VoiceAuthority.Context[]{context(other,owner,true,true,true,true),
            context(owner,other,true,true,true,true),context(owner,owner,false,true,true,true),
            context(owner,owner,true,false,true,true),context(owner,owner,true,true,false,true),
            context(owner,owner,true,true,true,false)})assertThrows(IllegalArgumentException.class,()->a.begin(c,0));
    }
    @Test void durableAckActivationAndPerTurnAuthorityCannotBeReplayed() {
        var a=new VoiceAuthority();var g=a.begin(good(),0);
        assertFalse(a.turn(g,good(),1));assertTrue(a.activate(g,good(),1));assertTrue(a.turn(g,good(),1));
        assertFalse(a.turn(g,context(other,owner,true,true,true,true),2));
        assertFalse(a.turn(g,context(owner,owner,true,false,true,true),2));
        assertFalse(a.turn(g,context(owner,owner,true,true,false,true),2));
        assertFalse(a.turn(g,context(owner,owner,true,true,true,false),2));
        assertFalse(a.turn(g,new VoiceAuthority.Context(owner,owner,"h_replacement",true,true,true,true),2));
        assertTrue(a.turn(g,good(),299_999));assertFalse(a.turn(g,good(),300_000));
        a.revoke(owner);assertFalse(a.turn(g,good(),3));assertFalse(a.activate(g,good(),3));
        var next=a.begin(good(),4);assertNotEquals(g.nonce(),next.nonce());assertFalse(a.turn(g,good(),4));
        assertTrue(a.activate(next,good(),5));a.clear();assertFalse(a.turn(next,good(),6));
    }
}
