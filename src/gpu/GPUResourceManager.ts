type GPUAllocation = GPUBuffer | GPUTexture

export class GPUResourceManager {
  #allocations = new Set<GPUAllocation>()
  #disposed = false

  own<T extends GPUAllocation>(allocation: T) {
    if (this.#disposed) {
      allocation.destroy()
      throw new DOMException('The WebGPU scene has been disposed.', 'AbortError')
    }
    this.#allocations.add(allocation)
    return allocation
  }

  release(allocation: GPUAllocation) {
    if (this.#allocations.delete(allocation)) allocation.destroy()
  }

  dispose() {
    this.#disposed = true
    for (const allocation of this.#allocations) allocation.destroy()
    this.#allocations.clear()
  }
}
