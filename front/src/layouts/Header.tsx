import { Burger, Group, Title, Button } from "@mantine/core";
import { useNavigate } from "react-router";
import { auth } from "../auth.tsx";

interface HeaderProps {
    opened: boolean;
    toggle: () => void;
}

export function Header({ opened, toggle }: HeaderProps) {
    const navigate = useNavigate();
    return (
        <Group h="100%" px="md" justify="space-between">
            <Group>
                <Burger
                    opened={opened}
                    onClick={toggle}
                    hiddenFrom="sm"
                    size="sm"
                    aria-label="Toggle navigation"
                />
                <Title order={3}>Area</Title>
            </Group>

            <Group gap="sm" visibleFrom="sm">
                <p>User Mail</p>
                <Button color="red" onClick={() => {
                    auth.logout();
                    navigate("/login");
                }}>
                    logout
                </Button>
            </Group>
        </Group>
    );
}