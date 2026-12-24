import { Label } from "@moix197/base-ui";

/** `htmlFor` is the id of the field it names: without it a screen reader does not say what the field is for. */
function FormLabel({ children, id, htmlFor }: { children: React.ReactNode; id?: string; htmlFor?: string }) {
    return (
        <>
            {children && (
                <div className="mb-1">
                    <Label id={id} htmlFor={htmlFor} className="text-secondary uppercase">
                        {children}
                    </Label>
                </div>
            )}
        </>
    );
}

export default FormLabel;
