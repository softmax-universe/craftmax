package com.softmax.craftmax.adapter.core;

import java.util.Map;

/**
 * One action request that passed the wire's schema check: the runtime-chosen {@code id}, the operation
 * ({@code mc.goto}), the helper it is for, its deadline and its arguments as plain Java values.
 */
public record Action(String id, String op, String body, int deadlineS, Map<String, Object> args, Map<String, String> delegation, String previewLease, String correlationId) {
    public Action(String id, String op, String body, int deadlineS, Map<String,Object> args, Map<String,String> delegation, String previewLease) {
        this(id,op,body,deadlineS,args,delegation,previewLease,"");
    }
    public Action(String id, String op, String body, int deadlineS, Map<String,Object> args) {
        this(id,op,body,deadlineS,args,Map.of(), "", "");
    }
	public Action(String id,String op,String body,int deadlineS,Map<String,Object> args,Map<String,String> delegation) {
        this(id,op,body,deadlineS,args,delegation, "", "");
    }
	public Action {
        delegation = Map.copyOf(delegation);
        correlationId = correlationId == null ? "" : correlationId;
		args = java.util.Collections.unmodifiableMap(new java.util.LinkedHashMap<>(args));
	}
}
