/**
 * @license
 * Copyright 2019 The Neuroglancer Authors
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *      http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import {mat4} from 'neuroglancer/util/geom';
import {ShardingParameters} from 'neuroglancer/datasource/precomputed/base';
import {ChunkLayoutOptions, makeSliceViewChunkSpecification, SliceViewChunkSource, SliceViewChunkSpecification, SliceViewChunkSpecificationBaseOptions, SliceViewChunkSpecificationOptions} from 'neuroglancer/sliceview/base';
import {DataType} from 'neuroglancer/sliceview/base';

export const PYCG_APP_VERSION = 1;
export const GRAPHENE_MESH_NEW_SEGMENT_RPC_ID = 'GrapheneMeshSource:NewSegment';

export enum VolumeChunkEncoding {
  RAW,
  JPEG,
  COMPRESSED_SEGMENTATION
}

export class VolumeChunkSourceParameters {
  url: string;
  encoding: VolumeChunkEncoding;
  sharding: ShardingParameters|undefined;

  static RPC_ID = 'graphene/VolumeChunkSource';
}


export class ChunkedGraphSourceParameters {
  url: string;

  static RPC_ID = 'graphene/ChunkedGraphSource';
}

export class MeshSourceParameters {
  manifestUrl: string;
  fragmentUrl: string;
  lod: number;
  sharding: Array<ShardingParameters>|undefined;
  nBitsForLayerId: number;
  /** nge: where each mesh piece is, read from its id (see getGrapheneFragmentBounds). */
  ngeBounds?: GrapheneFragmentBoundsParameters;

  static RPC_ID = 'graphene/MeshSource';
}

/**
 * nge (report 649): what is needed to read a mesh piece's box from its id. A
 * chunked graph node id is, from the top bit down: the layer, then the
 * chunk's x, y and z at that layer, then a number within the chunk.
 */
export interface GrapheneFragmentBoundsParameters {
  nBitsForLayerId: number;
  /** Bits per coordinate, by layer. */
  spatialBitMasks: {[layer: string]: number};
  fanout: number;
  /** A layer 2 chunk, in voxels. */
  chunkSize: number[];
  /** nm per voxel. */
  resolution: number[];
  /** The volume's voxel offset (chunk 0 may start there or at 0). */
  chunkOrigin: number[];
}

/**
 * nge: the box a mesh piece's id says it lies in, in the mesh's own space
 * (nm), padded by one layer 2 chunk on each side for meshes that reach a
 * little past their chunk. undefined when the id does not read as a node of
 * layer 2 or up: such a piece always counts as in view.
 */
export function getGrapheneFragmentBounds(
    fragmentId: string, p: GrapheneFragmentBoundsParameters): Float32Array|undefined {
  let s = fragmentId.charAt(0) === '~' ? fragmentId.substring(1) : fragmentId;
  const colon = s.indexOf(':');
  if (colon >= 0) s = s.substring(0, colon);
  if (!/^[0-9]+$/.test(s)) return undefined;
  let n: bigint;
  try {
    n = BigInt(s);
  } catch {
    return undefined;
  }
  const layerBits = p.nBitsForLayerId;
  const layer = Number(n >> BigInt(64 - layerBits));
  if (layer < 2) return undefined;
  const bits = Number(p.spatialBitMasks[String(layer)]);
  if (!Number.isFinite(bits) || bits <= 0) return undefined;
  const mask = (BigInt(1) << BigInt(bits)) - BigInt(1);
  const scale = Math.pow(p.fanout, layer - 2);
  const out = new Float32Array(6);
  for (let k = 0; k < 3; ++k) {
    const c = Number((n >> BigInt(64 - layerBits - bits * (k + 1))) & mask);
    const size = p.chunkSize[k] * scale;
    const pad = p.chunkSize[k];
    // The chunked graph counts chunks from the volume's voxel offset in some
    // places and from 0 in others, so the box covers both.
    const o = p.chunkOrigin[k];
    out[k] = (Math.min(o, 0) + c * size - pad) * p.resolution[k];
    out[k + 3] = (Math.max(o, 0) + (c + 1) * size + pad) * p.resolution[k];
  }
  return out;
}

export class MultiscaleMeshMetadata {
  transform: mat4;
  lodScaleMultiplier: number;
  vertexQuantizationBits: number;
  sharding: Array<ShardingParameters>|undefined;
}

import { Uint64 } from 'neuroglancer/util/uint64';

export const responseIdentity = async (x: any) => x;

export function isBaseSegmentId(segmentId: Uint64, nBitsForLayerId: number) {
  const layerId = Uint64.rshift(new Uint64(), segmentId, 64 - nBitsForLayerId);
  return Uint64.equal(layerId, Uint64.ONE);
}

export function getGrapheneFragmentKey(fragmentId: string) {
  const sharded = fragmentId.charAt(0) === '~';

  if (sharded) {
    const parts = fragmentId.substring(1).split(/:(.+)/);
    return {key:parts[0], fragmentId: parts[1]};
  } else {
    return {key:fragmentId, fragmentId: fragmentId};
  }
}

export const CHUNKED_GRAPH_LAYER_RPC_ID = 'ChunkedGraphLayer';
export const CHUNKED_GRAPH_RENDER_LAYER_UPDATE_SOURCES_RPC_ID = 'ChunkedGraphLayer:updateSources'
export const RENDER_RATIO_LIMIT = 5.0;

export interface ChunkedGraphChunkSpecificationBaseOptions extends
    SliceViewChunkSpecificationBaseOptions {
  /**
   * Specifies offset for use by backend.ts:GenericVolumeChunkSource.computeChunkBounds in
   * calculating chunk voxel coordinates.  The calculated chunk coordinates will be equal to the
   * voxel position (in chunkLayout coordinates) plus this value.
   *
   * Defaults to kZeroVec if not specified.
   */
  baseVoxelOffset?: Float32Array;
  dataType: DataType;
}

export interface ChunkedGraphChunkSpecificationOptions extends
    ChunkedGraphChunkSpecificationBaseOptions, SliceViewChunkSpecificationOptions<Uint32Array> {}

/**
 * Specifies parameters for ChunkedGraphChunkSpecification.getDefaults.
 */
export interface ChunkedGraphChunkSpecificationGetDefaultsOptions extends
    ChunkedGraphChunkSpecificationBaseOptions, ChunkLayoutOptions {}

/**
 * Specifies a chunk layout and voxel size.
 */
export interface ChunkedGraphChunkSpecification extends SliceViewChunkSpecification<Uint32Array> {
  baseVoxelOffset: Float32Array;
  dataType: DataType;
}

export function makeChunkedGraphChunkSpecification(options: ChunkedGraphChunkSpecificationOptions): ChunkedGraphChunkSpecification {
  const {rank, dataType} = options;
  const {baseVoxelOffset = new Float32Array(rank)} = options;

  return {
    ...makeSliceViewChunkSpecification(options),
    baseVoxelOffset,
    dataType,
  }
}

export interface ChunkedGraphChunkSource extends SliceViewChunkSource {
  spec: ChunkedGraphChunkSpecification;
}
