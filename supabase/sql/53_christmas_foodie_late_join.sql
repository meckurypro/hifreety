-- Owner decision, 25 December 2026: Christmas Foodie can be joined after saving has started, by paying the earlier months.
update public.foodie_packages set allow_late_join = true where name = 'Christmas Foodie - ₦150,000';
