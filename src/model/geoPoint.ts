import { Schema } from "mongoose";

// A place as stored, in GeoJSON for the 2dsphere indexes: longitude first.
export interface GeoPoint {
  type: "Point";
  coordinates: [number, number]; // [lng, lat]
}

// A place as the API takes and sends it.
export interface LatLng {
  lat: number;
  lng: number;
}

export const pointSchema = new Schema(
  {
    type: { type: String, enum: ["Point"], required: true },
    coordinates: { type: [Number], required: true },
  },
  { _id: false },
);

export const toPoint = ({ lat, lng }: LatLng): GeoPoint => ({ type: "Point", coordinates: [lng, lat] });

export const toLatLng = ({ coordinates: [lng, lat] }: GeoPoint): LatLng => ({ lat, lng });
