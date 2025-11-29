import { TitleLg } from "@moix197/base-ui";
import React from "react";

function Dashboard() {
    return (
        <div>
            <main className="flex-1">
                <TitleLg>Welcome to the Dashboard</TitleLg>
                <h1 className="text-2xl font-bold"></h1>
                <p className="mt-10 md:mt-2">
                    Select an option from the sidebar to get started.
                </p>
            </main>
        </div>
    );
}

export default Dashboard;
