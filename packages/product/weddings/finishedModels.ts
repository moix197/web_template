/** The stored records of a wedding business, by category. Built by hand: they keep the collections, hooks and indexes of the first release. */
import type { ProductFinishedModel } from "@moix197/helpers";
import { appliedDeliverableModel } from "./models/AppliedDeliverable.model";
import { deliverableModel } from "./models/Deliverable.model";
import { interestModel } from "./models/Interest.model";
import { projectModel } from "./models/Project.model";
import { shootSessionModel } from "./models/ShootSession.model";
import { taskModel } from "./models/Task.model";
import { weddingModel } from "./models/Weddings.model";

export const weddingsModels: Readonly<Record<string, ProductFinishedModel>> = {
    projects: projectModel,
    tasks: taskModel,
    weddings: weddingModel,
    interests: interestModel,
    deliverables: deliverableModel,
    applied_deliverables: appliedDeliverableModel,
    shoot_sessions: shootSessionModel,
};
