export type UpdateCbOptions = {
    data: any;
    category: string;
    itemId: string;
    arrayContext?: {
        arrayName: string;
        index: number;
    };
    parentValues?: any;
    activeIndex?: number;
};

export type UpdateCbFn = (options: UpdateCbOptions) => Promise<any>;
