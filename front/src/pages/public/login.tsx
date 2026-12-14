import { Button, Checkbox, Group, TextInput } from "@mantine/core";
import { useForm } from "@mantine/form";
//import { api, tokenStore } from "../../api/client.ts";
import { useNavigate } from "react-router";
import { auth } from "../../auth.tsx"

export default function Login() {
    const navigate = useNavigate();

    const form = useForm({
        mode: 'uncontrolled',
        initialValues: {
          email: '',
          termsOfService: false,
        },

        validate: {
            email: (value) => (/^\S+@\S+$/.test(value) ? null : 'Invalid email'),
        },
    });

    const handleSubmit = async (/*values: typeof form.values*/) => {
        // const { data, error } = await api.POST("/auth/login", { body: { email: values.email } });
        // if (error)
        //     return;
        // tokenStore.set(data.access_token);
        auth.login("fake-token");
        navigate("/dashboard", { replace: true });
    }

    return (
        <form onSubmit={form.onSubmit(handleSubmit)}>
            <TextInput
                withAsterisk
                label="email"
                placeholder="your@emil.com"
                key={form.key('email')}
                {...form.getInputProps('email')}
            />
            <Checkbox
                mt="md"
                label="I agree to sell my pricavcy"
                key={form.key('termsOfService')}
                {...form.getInputProps('termsOfService', {  type: 'checkbox' })}
            />
            <Group justify="flex-end" mt="md">
                <Button type="submit">Submit</Button>
            </Group>
        </form>
    );
}
