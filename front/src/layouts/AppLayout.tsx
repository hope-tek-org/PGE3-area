import { AppShell } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { Outlet } from "react-router";

import { Header } from "./Header.tsx";
import { NavBar } from "./NavBar.tsx";

export function AppLayout() {
    const [opened, { toggle }] = useDisclosure();

    return (
        <AppShell
            header={{ height: 60}}
            navbar={{width: 250, breakpoint: 'sm', collapsed: {mobile: !opened},}}
            padding="md"
        >
            <AppShell.Header>
                <Header opened={opened} toggle={toggle}/>
            </AppShell.Header>

            <AppShell.Navbar p="xs">
                <NavBar/>
            </AppShell.Navbar>

            <AppShell.Main>
                <Outlet />
            </AppShell.Main>
        </AppShell>
    )
}