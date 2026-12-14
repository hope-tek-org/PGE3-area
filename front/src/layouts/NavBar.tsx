import {AppShell, NavLink} from "@mantine/core"
import { Link, useLocation } from "react-router";

export function NavBar() {
    const { pathname } = useLocation();

    return (
        <>
            <AppShell.Section grow>
                <NavLink component={Link} to="/dashboard" label="Dashboard" active={pathname === "/dashboard"} />
                <NavLink component={Link} to="/services" label="Services" active={pathname === "/services"} />
                <NavLink component={Link} to="/workflows" label="Workflows" active={pathname === "/workflows"} />
            </AppShell.Section>
            <AppShell.Section>
                <NavLink component={Link} to="/settings" label="Settings" active={pathname === "/settings"} />
            </AppShell.Section>
        </>
    );
}