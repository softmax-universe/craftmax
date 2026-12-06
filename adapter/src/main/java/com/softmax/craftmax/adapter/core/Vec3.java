package com.softmax.craftmax.adapter.core;

/** A point in block space. Server-agnostic: core/ never sees a Bukkit type. */
public record Vec3(double x, double y, double z) {
	public Vec3 add(double dx, double dy, double dz) { return new Vec3(x + dx, y + dy, z + dz); }
	public Vec3 minus(Vec3 o) { return new Vec3(x - o.x, y - o.y, z - o.z); }
	public double length() { return Math.sqrt(x * x + y * y + z * z); }
	public double distance(Vec3 o) { return minus(o).length(); }
	public Vec3 scale(double k) { return new Vec3(x * k, y * k, z * k); }
}
