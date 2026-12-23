import mongoose from "mongoose";
import type { InferSchemaType, Model } from "mongoose";

const fileSystemSchema = new mongoose.Schema(
    {
        tenantId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Tenant",
            required: true,
            index: true,
        },
        name: {
            type: String,
            required: true,
        },
        isDirectory: {
            type: Boolean,
            required: true,
        },
        path: {
            type: String,
            required: true,
        },
        parentId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "FileSystem",
            default: null,
        },
        rootName: {
            type: String,
        },
        size: {
            type: Number,
            default: null, // For files only
        },
        mimeType: {
            type: String,
            default: null, // For files only
        },
        url: {
            type: String,
            default: null, // Signed URL for private buckets or public URL
        },
        uploadedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "UserTenant",
            required: false, // Optional for backwards compatibility
        },
        uploadedByDisplay: {
            name: { type: String },
            email: { type: String },
        },
        documentRef: {
            parentCollection: { type: String },
            parentId: { type: mongoose.Schema.Types.ObjectId },
            refKey: { type: String },
        },
    },
    { timestamps: true }
);

fileSystemSchema.index({ tenantId: 1, "documentRef.parentId": 1 });
fileSystemSchema.index({ tenantId: 1, parentId: 1 });
fileSystemSchema.index({ tenantId: 1, path: 1 }, { unique: true });
fileSystemSchema.index({ tenantId: 1, name: 1 });

const FileSystemModel: Model<InferSchemaType<typeof fileSystemSchema>> =
    mongoose.models.FileSystem ||
    mongoose.model("FileSystem", fileSystemSchema);

export default FileSystemModel;
