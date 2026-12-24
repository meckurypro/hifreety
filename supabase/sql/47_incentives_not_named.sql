-- The incentive on the 1 Year Plan is not fixed, so it is no longer described as foodstuff.
update public.savings_packages
set incentive_title = 'Non-cash appreciation',
    incentive_details = 'Hifreety gives a non-cash appreciation once your contribution is cleared. It is collected in person, wearing your Hifreety T-shirt or cap.'
where name = '1 Year Plan' and incentive_title = 'Foodstuff';
