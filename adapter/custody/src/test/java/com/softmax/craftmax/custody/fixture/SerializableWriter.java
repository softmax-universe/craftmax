package com.softmax.craftmax.custody.fixture;

import java.io.Serializable;
import java.util.Map;
import java.util.function.BiFunction;

/** Separate input: rejection must not invalidate the normal fixture classes. */
public class SerializableWriter {
    public Object reference(Map<String,Object> map) {
        return (BiFunction<String,Object,Object> & Serializable) map::put;
    }
}
