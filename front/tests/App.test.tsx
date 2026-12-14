//import { MantineProvider } from '@mantine/core';
import { render/*, screen*/ } from '@testing-library/react'
import App from '../src/App'
import { MemoryRouter } from 'react-router';

test.skip('Print Hello World', () => {
    render(
        <MemoryRouter initialEntries={["/"]}>
                <App />
            </MemoryRouter>
    );
    //expect(screen.getByText('Hello World')).toBeInTheDocument()
})
