import type { HomeConfig } from "@moix197/helpers";

/**
 * Dashboard home page configuration for the Weddings industry
 *
 * Defines role-based widgets shown on the dashboard homepage.
 * Widgets can reference any category within the weddings industry.
 */
export const homeWeddingsConfig: HomeConfig = {
  dashboardWidgets: {
    owner: [
      {
        type: "stats",
        layout: {
          className: "col-span-1",
        },
        props: {
          title: "Total Projects",
          category: "projects",
          statType: "count",
          icon: "FaHeart",
        },
      },
      {
        type: "upcoming",
        layout: {
          className: "col-span-1 md:col-span-2",
        },
        props: {
          title: "Upcoming Projects",
          category: "projects",
          dateField: "eventDate",
          limit: 5,
          displayFields: [
            { key: "title", label: "Client" },
            { key: "eventDate", label: "Date", type: "date" },
            { key: "status", label: "Status" },
          ],
          linkPattern: "/dashboard/{tenantSlug}/projects/{_id}",
        },
      },
      {
        type: "recent",
        layout: {
          className: "col-span-1 md:col-span-3",
        },
        props: {
          title: "Recent Projects",
          category: "projects",
          limit: 5,
          displayFields: [
            { key: "title", label: "Title" },
            { key: "status", label: "Status" },
            { key: "stage", label: "Stage" },
          ],
          linkPattern: "/dashboard/{tenantSlug}/projects/{_id}",
        },
      },
    ],
    user: [
      {
        type: "upcoming",
        props: {
          title: "My Upcoming Events",
          category: "weddings",
          dateField: "eventDate",
          filters: { "assignees.subjectId": "{userTenantId}" },
          limit: 5,
          displayFields: [
            { key: "title", label: "Client" },
            { key: "eventDate", label: "Date", type: "date" },
            { key: "venue", label: "Venue" },
          ],
          linkPattern: "/dashboard/{tenantSlug}/weddings/{_id}",
        },
      },
      {
        type: "stats",
        props: {
          title: "My Assigned Weddings",
          category: "weddings",
          filters: { "assignees.subjectId": "{userTenantId}" },
          statType: "count",
          icon: "FaCalendar",
        },
      },
    ],
    viewer: [
      {
        type: "stats",
        props: {
          title: "Total Weddings",
          category: "weddings",
          statType: "count",
          icon: "FaHeart",
        },
      },
    ],
  },
};

export default homeWeddingsConfig;
